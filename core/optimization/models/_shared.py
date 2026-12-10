from __future__ import annotations

import math
import time
from collections.abc import Callable, Sequence
from dataclasses import dataclass, field, replace
from enum import StrEnum

import numpy as np
import scipy.optimize

from core.contracts.common import BilingualText
from core.contracts.optimization import OptimizationStatus
from core.optimization.base import SolverBackend, is_backend_available

_EPS = 1e-6
_FEAS_TOL = 1e-6
_INT_TOL = 1e-6
_REL_TOL = 1e-6


class SolveStatus(StrEnum):
    """Normalised backend outcome shared by the MILP and LP wrappers."""

    OPTIMAL = "OPTIMAL"
    FEASIBLE = "FEASIBLE"
    INFEASIBLE = "INFEASIBLE"
    UNBOUNDED = "UNBOUNDED"
    ERROR = "ERROR"


def contract_status(status: SolveStatus) -> OptimizationStatus:
    """Map a normalised outcome onto the public `OptimizationStatus` enum."""
    if status == SolveStatus.OPTIMAL:
        return OptimizationStatus.OPTIMAL
    if status == SolveStatus.FEASIBLE:
        return OptimizationStatus.FEASIBLE
    if status == SolveStatus.INFEASIBLE:
        return OptimizationStatus.INFEASIBLE
    return OptimizationStatus.ERROR


@dataclass(frozen=True)
class VectorCheck:
    """Independent re-validation of a solver vector against the model that produced it."""

    feasible: bool
    row_violation: float
    bound_violation: float
    integrality_violation: float
    objective: float | None
    failures: tuple[str, ...]


def check_vector(
    *,
    c: np.ndarray,
    a_ub: np.ndarray,
    b_ub: np.ndarray,
    lower: np.ndarray,
    upper: np.ndarray,
    integrality: np.ndarray,
    x: np.ndarray,
    reported_objective: float | None = None,
) -> VectorCheck:
    """Recompute constraints, bounds, integrality and the objective from scratch."""
    vector = np.asarray(x, dtype=float)
    failures: list[str] = []

    if vector.shape != c.shape:
        return VectorCheck(False, math.inf, math.inf, math.inf, None, ("shape",))
    if not np.all(np.isfinite(vector)):
        return VectorCheck(False, math.inf, math.inf, math.inf, None, ("non_finite_vector",))

    row_violation = 0.0
    if a_ub.size:
        row_violation = float(np.max(a_ub @ vector - b_ub))
        if row_violation > _FEAS_TOL:
            failures.append("constraint")

    bound_violation = float(
        max(
            np.max(lower - vector) if lower.size else 0.0,
            np.max(vector - upper) if upper.size else 0.0,
        )
    )
    if bound_violation > _FEAS_TOL:
        failures.append("bound")

    integrality_violation = 0.0
    if integrality.size and np.any(integrality):
        flagged = np.flatnonzero(integrality)
        integrality_violation = float(
            np.max(np.abs(vector[flagged] - np.round(vector[flagged])))
        )
        if integrality_violation > _INT_TOL:
            failures.append("integrality")

    objective = float(c @ vector)
    if not math.isfinite(objective):
        failures.append("objective")
    elif reported_objective is not None and math.isfinite(reported_objective):
        scale = max(1.0, abs(objective))
        if abs(objective - float(reported_objective)) > _REL_TOL * scale:
            failures.append("objective_mismatch")

    return VectorCheck(
        feasible=not failures,
        row_violation=row_violation,
        bound_violation=bound_violation,
        integrality_violation=integrality_violation,
        objective=objective if math.isfinite(objective) else None,
        failures=tuple(failures),
    )


@dataclass(frozen=True)
class MilpSpec:
    """A minimisation MILP: `c @ x` subject to `a_ub @ x <= b_ub` and box/integrality."""

    c: np.ndarray
    integrality: np.ndarray
    lower: np.ndarray
    upper: np.ndarray
    a_ub: np.ndarray
    b_ub: np.ndarray
    row_names: tuple[str, ...]

    def row_index(self, name: str) -> int:
        try:
            return self.row_names.index(name)
        except ValueError as exc:  # pragma: no cover
            raise KeyError(f"Unknown constraint row '{name}'.") from exc

    def with_row_limit(self, name: str, new_limit: float) -> MilpSpec:
        idx = self.row_index(name)
        patched = np.array(self.b_ub, dtype=float, copy=True)
        patched[idx] = float(new_limit)
        return replace(self, b_ub=patched)

    def with_limits(self, limits: dict[str, float]) -> MilpSpec:
        patched = np.array(self.b_ub, dtype=float, copy=True)
        for name, value in limits.items():
            patched[self.row_index(name)] = float(value)
        return replace(self, b_ub=patched)


@dataclass(frozen=True)
class MilpSolution:
    """Outcome of a MILP solve, including the independent validation of its vector."""

    status: SolveStatus
    x: np.ndarray | None
    objective: float | None
    message: str
    mip_gap: float | None = None
    raw_status: int | None = None
    check: VectorCheck | None = None

    @property
    def has_plan(self) -> bool:
        return self.x is not None and self.objective is not None


def _from_backend(status_code: int | None, code_map: dict[int, SolveStatus]) -> SolveStatus:
    if status_code is None:
        return SolveStatus.ERROR
    return code_map.get(int(status_code), SolveStatus.ERROR)


_MILP_CODES = {
    0: SolveStatus.OPTIMAL,
    1: SolveStatus.FEASIBLE,
    2: SolveStatus.INFEASIBLE,
    3: SolveStatus.UNBOUNDED,
}
_LP_CODES = {
    0: SolveStatus.OPTIMAL,
    1: SolveStatus.FEASIBLE,
    2: SolveStatus.INFEASIBLE,
    3: SolveStatus.UNBOUNDED,
}


def _finish_milp(
    *,
    spec: MilpSpec,
    status: SolveStatus,
    vector: np.ndarray | None,
    reported_objective: float | None,
    message: str,
    raw_status: int | None,
    gap: float | None,
) -> MilpSolution:
    """Validate a backend vector against `spec` and turn it into a `MilpSolution`."""
    if status in {SolveStatus.OPTIMAL, SolveStatus.FEASIBLE} and vector is not None:
        check = check_vector(
            c=spec.c,
            a_ub=spec.a_ub,
            b_ub=spec.b_ub,
            lower=spec.lower,
            upper=spec.upper,
            integrality=spec.integrality,
            x=vector,
            reported_objective=reported_objective,
        )
        if not check.feasible:
            return MilpSolution(
                SolveStatus.ERROR,
                None,
                None,
                f"Backend vector failed validation ({', '.join(check.failures)}): {message}",
                gap,
                raw_status,
                check,
            )
        return MilpSolution(status, vector, check.objective, message, gap, raw_status, check)

    if status == SolveStatus.FEASIBLE:
        return MilpSolution(
            SolveStatus.ERROR,
            None,
            None,
            f"Time or iteration limit hit with no usable incumbent: {message}",
            gap,
            raw_status,
        )

    return MilpSolution(
        status,
        None,
        None,
        message or f"MILP solve ended with status {raw_status}",
        gap,
        raw_status,
    )


def _solve_milp_highs(spec: MilpSpec, time_limit_ms: int) -> MilpSolution:
    """Solve a `MilpSpec` with SciPy HiGHS."""
    constraints: list[scipy.optimize.LinearConstraint] = []
    if spec.a_ub.size:
        constraints.append(scipy.optimize.LinearConstraint(spec.a_ub, -np.inf, spec.b_ub))

    try:
        res = scipy.optimize.milp(
            c=spec.c,
            integrality=spec.integrality,
            bounds=scipy.optimize.Bounds(spec.lower, spec.upper),
            constraints=constraints,
            options={
                "time_limit": max(0.01, time_limit_ms / 1000.0),
                "presolve": True,
                "disp": False,
            },
        )
    except Exception as exc:  # noqa: BLE001
        return MilpSolution(SolveStatus.ERROR, None, None, f"MILP backend raised: {exc}")

    raw_status = getattr(res, "status", None)
    raw_x = getattr(res, "x", None)
    raw_fun = getattr(res, "fun", None)
    gap_raw = getattr(res, "mip_gap", None)
    return _finish_milp(
        spec=spec,
        status=_from_backend(raw_status, _MILP_CODES),
        vector=None if raw_x is None else np.asarray(raw_x, dtype=float),
        reported_objective=float(raw_fun) if raw_fun is not None else None,
        message=str(getattr(res, "message", "") or ""),
        raw_status=int(raw_status) if raw_status is not None else None,
        gap=float(gap_raw) if gap_raw is not None else None,
    )


_ORTOOLS_MILP_SOLVERS = {
    SolverBackend.ORTOOLS_SCIP: "SCIP",
    SolverBackend.ORTOOLS_CBC: "CBC",
}


def _integer_bound(value: float, *, upper: bool) -> float:
    """Snap an integer variable's bound to the feasible integer hull."""
    if not math.isfinite(value):
        return value
    return float(math.floor(value) if upper else math.ceil(value))


def _solve_milp_ortools(spec: MilpSpec, time_limit_ms: int, solver_id: str) -> MilpSolution:
    """Solve a `MilpSpec` with an OR-Tools MIP solver (SCIP or CBC)."""
    from ortools.linear_solver import pywraplp  # type: ignore[import-not-found]

    solver = pywraplp.Solver.CreateSolver(solver_id)
    if solver is None:
        return MilpSolution(
            SolveStatus.ERROR, None, None, f"OR-Tools solver '{solver_id}' is unavailable."
        )

    solver.SetTimeLimit(int(max(1, time_limit_ms)))
    infinity = solver.infinity()
    variables = []
    for index, (lower, upper, is_integer) in enumerate(
        zip(spec.lower, spec.upper, spec.integrality, strict=True)
    ):
        low = float(lower)
        high = float(upper)
        if is_integer:
            low = _integer_bound(low, upper=False)
            high = _integer_bound(high, upper=True)
            variables.append(
                solver.IntVar(low, infinity if not math.isfinite(high) else high, f"x_{index}")
            )
        else:
            variables.append(
                solver.NumVar(low, infinity if not math.isfinite(high) else high, f"x_{index}")
            )

    for row_idx in range(len(spec.b_ub)):
        row = solver.Constraint(-infinity, float(spec.b_ub[row_idx]), f"c_{row_idx}")
        for col_idx, coeff in enumerate(spec.a_ub[row_idx]):
            if abs(coeff) > 1e-15:
                row.SetCoefficient(variables[col_idx], float(coeff))

    objective = solver.Objective()
    for col_idx, coeff in enumerate(spec.c):
        objective.SetCoefficient(variables[col_idx], float(coeff))
    objective.SetMinimization()

    status = solver.Solve()
    usable = status in (pywraplp.Solver.OPTIMAL, pywraplp.Solver.FEASIBLE)
    vector = (
        np.array([variable.solution_value() for variable in variables], dtype=float)
        if usable
        else None
    )
    return _finish_milp(
        spec=spec,
        status=_from_backend(status, _MILP_CODES),
        vector=vector,
        reported_objective=float(objective.Value()) if vector is not None else None,
        message=f"{solver_id} status {int(status)}",
        raw_status=int(status),
        gap=None,
    )


_CVXPY_STATUS = {
    "optimal": SolveStatus.OPTIMAL,
    "optimal_inaccurate": SolveStatus.FEASIBLE,
    "infeasible": SolveStatus.INFEASIBLE,
    "infeasible_inaccurate": SolveStatus.INFEASIBLE,
    "unbounded": SolveStatus.UNBOUNDED,
    "unbounded_inaccurate": SolveStatus.UNBOUNDED,
    "solver_error": SolveStatus.ERROR,
    "user_limit": SolveStatus.ERROR,
}
_CVXPY_RAW_CODES = {
    "optimal": 0,
    "optimal_inaccurate": 1,
    "infeasible": 2,
    "infeasible_inaccurate": 2,
    "unbounded": 3,
    "unbounded_inaccurate": 3,
}
_CVXPY_LP_SOLVER = "CLARABEL"
_CVXPY_LP_TOLERANCE = 1e-10

_SLACK_SAFETY_RELATIVE = 1e-6
_CVXPY_MILP_SOLVER = "SCIPY"


def _cvxpy_blocks(
    integrality: np.ndarray,
) -> tuple[np.ndarray, np.ndarray, bool]:
    """Split column indices into the integer block and the continuous block."""
    integer_mask = np.asarray(integrality, dtype=int).astype(bool)
    integer_idx = np.flatnonzero(integer_mask)
    continuous_idx = np.flatnonzero(~integer_mask)
    return integer_idx, continuous_idx, bool(integer_idx.size)


def _solve_milp_cvxpy(spec: MilpSpec, time_limit_ms: int) -> MilpSolution:
    """Solve a `MilpSpec` through CVXPY's SciPy/HiGHS mixed-integer interface."""
    import cvxpy as cp

    integer_idx, continuous_idx, _ = _cvxpy_blocks(spec.integrality)
    integer_block = cp.Variable(int(integer_idx.size), integer=True)
    continuous_block = cp.Variable(int(continuous_idx.size))
    vector = np.zeros(len(spec.c), dtype=float)
    blocks = []
    if integer_idx.size:
        blocks.append((integer_idx, integer_block))
    if continuous_idx.size:
        blocks.append((continuous_idx, continuous_block))

    constraints: list[object] = []
    if spec.a_ub.size:
        lhs = sum((spec.a_ub[:, idx] @ block for idx, block in blocks), start=0.0)
        constraints.append(lhs <= spec.b_ub)
    for idx, block in blocks:
        finite_lower = np.isfinite(spec.lower[idx])
        finite_upper = np.isfinite(spec.upper[idx])
        if finite_lower.any():
            constraints.append(block[finite_lower] >= spec.lower[idx][finite_lower])
        if finite_upper.any():
            constraints.append(block[finite_upper] <= spec.upper[idx][finite_upper])

    objective = sum((spec.c[idx] @ block for idx, block in blocks), start=0.0)
    problem = cp.Problem(cp.Minimize(objective), constraints)
    try:
        problem.solve(
            solver=getattr(cp, _CVXPY_MILP_SOLVER),
            scipy_options={"time_limit": max(0.01, time_limit_ms / 1000.0), "disp": False},
        )
    except Exception as exc:  # noqa: BLE001
        return MilpSolution(SolveStatus.ERROR, None, None, f"CVXPY backend raised: {exc}")

    status = _CVXPY_STATUS.get(str(problem.status), SolveStatus.ERROR)
    if status in {SolveStatus.OPTIMAL, SolveStatus.FEASIBLE}:
        for idx, block in blocks:
            if block.value is None:
                return MilpSolution(status, None, None, f"CVXPY status '{problem.status}'")
            vector[idx] = np.asarray(block.value, dtype=float).ravel()
    extra = problem.solver_stats.extra_stats or {}
    gap = extra.get("mip_gap") if isinstance(extra, dict) else None
    return _finish_milp(
        spec=spec,
        status=status,
        vector=vector if status in {SolveStatus.OPTIMAL, SolveStatus.FEASIBLE} else None,
        reported_objective=(
            float(problem.value)
            if status in {SolveStatus.OPTIMAL, SolveStatus.FEASIBLE}
            and problem.value is not None
            else None
        ),
        message=f"CVXPY/{_CVXPY_MILP_SOLVER} status '{problem.status}'",
        raw_status=_CVXPY_RAW_CODES.get(str(problem.status)),
        gap=float(gap) if gap is not None else None,
    )


def solve_milp(
    spec: MilpSpec,
    time_limit_ms: int,
    backend: SolverBackend = SolverBackend.SCIPY_HIGHS,
) -> MilpSolution:
    """Solve a `MilpSpec` on the chosen backend, then validate the vector it returns."""
    if backend == SolverBackend.SCIPY_HIGHS:
        if not is_backend_available(SolverBackend.SCIPY_HIGHS):
            raise RuntimeError(
                "MILP models #2/#3 require SciPy HiGHS (`scipy.optimize.milp`). "
                "Install `scipy` or run these models on an environment that has it."
            )
        return _solve_milp_highs(spec, time_limit_ms)

    if backend == SolverBackend.CVXPY:
        if not is_backend_available(SolverBackend.CVXPY):
            raise RuntimeError("Backend 'cvxpy' is not installed in this environment.")
        return _solve_milp_cvxpy(spec, time_limit_ms)

    solver_id = _ORTOOLS_MILP_SOLVERS.get(backend)
    if solver_id is None:
        usable = ", ".join(
            sorted({*_ORTOOLS_MILP_SOLVERS, SolverBackend.SCIPY_HIGHS, SolverBackend.CVXPY})
        )
        raise RuntimeError(
            f"Backend '{backend}' cannot solve a MILP; use one of: {usable}."
        )
    return _solve_milp_ortools(spec, time_limit_ms, solver_id)


@dataclass(frozen=True)
class LpSolution:
    """Outcome of an LP solve with exact duals and the validated primal vector."""

    status: SolveStatus
    x: np.ndarray | None
    objective: float | None
    marginals: np.ndarray | None
    residuals: np.ndarray | None
    message: str
    raw_status: int | None = None
    check: VectorCheck | None = None

    @property
    def has_plan(self) -> bool:
        return self.x is not None and self.objective is not None


def _solve_lp_scipy(
    *,
    c: np.ndarray,
    a_ub: np.ndarray,
    b_ub: np.ndarray,
    bounds: list[tuple[float, float | None]],
    integrality: np.ndarray,
    time_limit_ms: int,
) -> LpSolution:
    try:
        res = scipy.optimize.linprog(
            c=c,
            A_ub=a_ub if len(b_ub) > 0 else None,
            b_ub=b_ub if len(b_ub) > 0 else None,
            bounds=bounds,
            method="highs",
            options={"time_limit": max(0.01, time_limit_ms / 1000.0)},
        )
    except Exception as exc:  # noqa: BLE001
        return LpSolution(SolveStatus.ERROR, None, None, None, None, f"LP backend raised: {exc}")

    raw_status = getattr(res, "status", None)
    message = str(getattr(res, "message", "") or "")
    status = _from_backend(raw_status, _LP_CODES)

    lower = np.array([b[0] for b in bounds], dtype=float)
    upper = np.array([np.inf if b[1] is None else b[1] for b in bounds], dtype=float)

    if status in {SolveStatus.OPTIMAL, SolveStatus.FEASIBLE} and res.x is not None:
        vector = np.asarray(res.x, dtype=float)
        check = check_vector(
            c=c,
            a_ub=a_ub,
            b_ub=b_ub,
            lower=lower,
            upper=upper,
            integrality=integrality,
            x=vector,
            reported_objective=float(res.fun) if res.fun is not None else None,
        )
        if not check.feasible:
            return LpSolution(
                SolveStatus.ERROR,
                None,
                None,
                None,
                None,
                f"Backend vector failed validation ({', '.join(check.failures)}): {message}",
                int(raw_status) if raw_status is not None else None,
                check,
            )
        ineq = getattr(res, "ineqlin", None)
        marginals = (
            np.asarray(ineq.marginals, dtype=float)
            if ineq is not None and ineq.marginals is not None
            else np.zeros(len(b_ub), dtype=float)
        )
        residuals = (
            np.asarray(ineq.residual, dtype=float)
            if ineq is not None and ineq.residual is not None
            else np.maximum(0.0, b_ub - a_ub @ vector)
        )
        return LpSolution(
            status,
            vector,
            check.objective,
            marginals,
            residuals,
            message,
            int(raw_status) if raw_status is not None else None,
            check,
        )

    return LpSolution(
        status,
        None,
        None,
        None,
        None,
        message or f"LP solve ended with status {raw_status}",
        int(raw_status) if raw_status is not None else None,
    )


def canonical_dual(value: float) -> float:
    """Round a dual value and normalise a negative zero to `0.0`."""
    return round(float(value), 6) + 0.0


def _glop_has_feasible_point(
    *,
    a_ub: np.ndarray,
    b_ub: np.ndarray,
    bounds: list[tuple[float, float | None]],
    time_limit_ms: int,
) -> bool:
    """Check that the LP region is non-empty by minimising total row violation."""
    from ortools.linear_solver import pywraplp  # type: ignore[import-not-found]

    solver = pywraplp.Solver.CreateSolver("GLOP")
    if solver is None:
        return False
    solver.SetTimeLimit(int(max(20, time_limit_ms)))
    infinity = solver.infinity()
    variables = [
        solver.NumVar(lb, infinity if ub is None else ub, f"x_{i}")
        for i, (lb, ub) in enumerate(bounds)
    ]
    slacks = [solver.NumVar(0.0, infinity, f"s_{row_idx}") for row_idx in range(len(b_ub))]
    for row_idx in range(len(b_ub)):
        row = solver.Constraint(-infinity, float(b_ub[row_idx]), f"c_{row_idx}")
        for col_idx, coeff in enumerate(a_ub[row_idx]):
            if abs(coeff) > 1e-15:
                row.SetCoefficient(variables[col_idx], float(coeff))
        row.SetCoefficient(slacks[row_idx], -1.0)

    objective = solver.Objective()
    for slack in slacks:
        objective.SetCoefficient(slack, 1.0)
    objective.SetMinimization()

    if solver.Solve() != pywraplp.Solver.OPTIMAL:
        return False
    scale = max(1.0, float(np.max(np.abs(b_ub))) if len(b_ub) else 1.0)
    return objective.Value() <= _FEAS_TOL * scale


def _solve_lp_glop(
    *,
    c: np.ndarray,
    a_ub: np.ndarray,
    b_ub: np.ndarray,
    bounds: list[tuple[float, float | None]],
    integrality: np.ndarray,
    time_limit_ms: int,
) -> LpSolution:
    from ortools.linear_solver import pywraplp  # type: ignore[import-not-found]

    solver = pywraplp.Solver.CreateSolver("GLOP")
    if solver is None:
        return LpSolution(SolveStatus.ERROR, None, None, None, None, "GLOP unavailable")
    solver.SetTimeLimit(int(max(20, time_limit_ms)))

    inf = solver.infinity()
    variables = [
        solver.NumVar(lb, inf if ub is None else ub, f"x_{i}")
        for i, (lb, ub) in enumerate(bounds)
    ]
    constraints = []
    for row_idx in range(len(b_ub)):
        ct = solver.Constraint(-inf, float(b_ub[row_idx]), f"c_{row_idx}")
        for col_idx, coeff in enumerate(a_ub[row_idx]):
            if abs(coeff) > 1e-15:
                ct.SetCoefficient(variables[col_idx], float(coeff))
        constraints.append(ct)

    objective = solver.Objective()
    for col_idx, coeff in enumerate(c):
        objective.SetCoefficient(variables[col_idx], float(coeff))
    objective.SetMinimization()

    status = solver.Solve()
    raw_status = int(status)
    if status not in (pywraplp.Solver.OPTIMAL, pywraplp.Solver.FEASIBLE):
        mapped = _from_backend(status, _LP_CODES)
        if mapped == SolveStatus.INFEASIBLE and _glop_has_feasible_point(
            a_ub=a_ub, b_ub=b_ub, bounds=bounds, time_limit_ms=time_limit_ms
        ):
            mapped = SolveStatus.UNBOUNDED
        return LpSolution(mapped, None, None, None, None, f"GLOP status {raw_status}", raw_status)

    vector = np.array([v.solution_value() for v in variables], dtype=float)
    lower = np.array([b[0] for b in bounds], dtype=float)
    upper = np.array([np.inf if b[1] is None else b[1] for b in bounds], dtype=float)
    check = check_vector(
        c=c,
        a_ub=a_ub,
        b_ub=b_ub,
        lower=lower,
        upper=upper,
        integrality=integrality,
        x=vector,
        reported_objective=float(objective.Value()),
    )
    if not check.feasible:
        return LpSolution(
            SolveStatus.ERROR,
            None,
            None,
            None,
            None,
            f"GLOP vector failed validation ({', '.join(check.failures)})",
            raw_status,
            check,
        )
    marginals = (
        np.array([ct.dual_value() for ct in constraints], dtype=float)
        if status == pywraplp.Solver.OPTIMAL
        else None
    )
    residuals = b_ub - (a_ub @ vector) if len(b_ub) > 0 else np.zeros(0, dtype=float)
    return LpSolution(
        _from_backend(status, _LP_CODES),
        vector,
        check.objective,
        marginals,
        residuals,
        "GLOP optimal" if status == pywraplp.Solver.OPTIMAL else f"GLOP status {raw_status}",
        raw_status,
        check,
    )


def _solve_lp_cvxpy(
    *,
    c: np.ndarray,
    a_ub: np.ndarray,
    b_ub: np.ndarray,
    bounds: list[tuple[float, float | None]],
    integrality: np.ndarray,
    time_limit_ms: int,
) -> LpSolution:
    """Solve an LP with CVXPY/CLARABEL, returning exact duals and the validated vector."""
    import cvxpy as cp

    lower = np.array([b[0] for b in bounds], dtype=float)
    upper = np.array([np.inf if b[1] is None else b[1] for b in bounds], dtype=float)
    variable = cp.Variable(len(c))
    constraints: list[object] = []
    row_constraint = None
    if len(b_ub) > 0:
        row_constraint = a_ub @ variable <= b_ub
        constraints.append(row_constraint)
    finite_lower = np.isfinite(lower)
    finite_upper = np.isfinite(upper)
    if finite_lower.any():
        constraints.append(variable[finite_lower] >= lower[finite_lower])
    if finite_upper.any():
        constraints.append(variable[finite_upper] <= upper[finite_upper])

    problem = cp.Problem(cp.Minimize(c @ variable), constraints)
    try:
        problem.solve(
            solver=getattr(cp, _CVXPY_LP_SOLVER),
            time_limit=max(0.01, time_limit_ms / 1000.0),
            tol_gap_abs=_CVXPY_LP_TOLERANCE,
            tol_gap_rel=_CVXPY_LP_TOLERANCE,
            tol_feas=_CVXPY_LP_TOLERANCE,
        )
    except Exception as exc:  # noqa: BLE001
        return LpSolution(SolveStatus.ERROR, None, None, None, None, f"CVXPY backend raised: {exc}")

    raw_status = _CVXPY_RAW_CODES.get(str(problem.status))
    status = _CVXPY_STATUS.get(str(problem.status), SolveStatus.ERROR)
    message = f"CVXPY/{_CVXPY_LP_SOLVER} status '{problem.status}'"
    if status not in {SolveStatus.OPTIMAL, SolveStatus.FEASIBLE} or variable.value is None:
        return LpSolution(status, None, None, None, None, message, raw_status)

    vector = np.asarray(variable.value, dtype=float).ravel()
    check = check_vector(
        c=c,
        a_ub=a_ub,
        b_ub=b_ub,
        lower=lower,
        upper=upper,
        integrality=integrality,
        x=vector,
        reported_objective=float(problem.value) if problem.value is not None else None,
    )
    if not check.feasible:
        return LpSolution(
            SolveStatus.ERROR,
            None,
            None,
            None,
            None,
            f"CVXPY vector failed validation ({', '.join(check.failures)}): {message}",
            raw_status,
            check,
        )
    duals = None if row_constraint is None else row_constraint.dual_value
    marginals = (
        -np.asarray(duals, dtype=float).ravel()
        if duals is not None and status == SolveStatus.OPTIMAL
        else None
    )
    residuals = b_ub - (a_ub @ vector) if len(b_ub) > 0 else np.zeros(0, dtype=float)
    return LpSolution(
        status, vector, check.objective, marginals, residuals, message, raw_status, check
    )


def run_lp(
    *,
    backend: SolverBackend,
    c: np.ndarray,
    a_ub: np.ndarray,
    b_ub: np.ndarray,
    bounds: list[tuple[float, float | None]],
    time_limit_ms: int,
) -> LpSolution:
    """Solve an LP on the resolved backend, returning validated primals and duals."""
    integrality = np.zeros(len(c), dtype=int)
    if backend == SolverBackend.ORTOOLS_GLOP:
        return _solve_lp_glop(
            c=c,
            a_ub=a_ub,
            b_ub=b_ub,
            bounds=bounds,
            integrality=integrality,
            time_limit_ms=time_limit_ms,
        )
    if backend == SolverBackend.CVXPY:
        if not is_backend_available(SolverBackend.CVXPY):
            raise RuntimeError("Backend 'cvxpy' is not installed in this environment.")
        return _solve_lp_cvxpy(
            c=c,
            a_ub=a_ub,
            b_ub=b_ub,
            bounds=bounds,
            integrality=integrality,
            time_limit_ms=time_limit_ms,
        )
    return _solve_lp_scipy(
        c=c,
        a_ub=a_ub,
        b_ub=b_ub,
        bounds=bounds,
        integrality=integrality,
        time_limit_ms=time_limit_ms,
    )


@dataclass
class SolveBudget:
    """Wall-clock budget that covers the strict solve and every sensitivity re-solve."""

    total_ms: int
    started: float = field(default_factory=time.perf_counter)

    @property
    def elapsed_ms(self) -> float:
        return (time.perf_counter() - self.started) * 1000.0

    def remaining_ms(self) -> int:
        return max(0, int(self.total_ms - self.elapsed_ms))

    def stage_ms(self, *, reserve_ms: int = 0, cap_ms: int = 800, floor_ms: int = 10) -> int:
        available = self.remaining_ms() - reserve_ms
        return int(max(floor_ms, min(cap_ms, available)))


@dataclass
class SensitivityTracker:
    """Budgeted finite-difference sensitivity for integer models."""

    budget: SolveBudget
    max_rows: int = 4
    cap_ms: int = 250
    measured: int = 0
    unmeasured: int = 0
    elapsed_ms: float = 0.0

    def can_probe(self) -> bool:
        return self.measured < self.max_rows and self.budget.remaining_ms() >= 30

    def slice_ms(self) -> int:
        return int(max(10, min(self.cap_ms, self.budget.remaining_ms() - 10)))

    def probe(
        self,
        *,
        base_objective: float,
        solve_at: Callable[[float], float | None],
        delta: float,
    ) -> float | None:
        """Return the right-hand derivative estimate, or None when it was not measured."""
        if delta <= 0:
            return None
        if not self.can_probe():
            self.unmeasured += 1
            return None
        t0 = time.perf_counter()
        try:
            value = solve_at(delta)
        finally:
            self.elapsed_ms += (time.perf_counter() - t0) * 1000.0
        if value is None or not math.isfinite(value):
            self.unmeasured += 1
            return None
        self.measured += 1
        return (float(value) - base_objective) / delta

    def decision_variables(self) -> dict[str, float]:
        return {
            "sensitivity_measured_rows": float(self.measured),
            "sensitivity_unmeasured_rows": float(self.unmeasured),
            "sensitivity_time_ms": round(self.elapsed_ms, 3),
            "sensitivity_available": 1.0 if self.measured > 0 else 0.0,
        }


_PROVENANCE = {
    "exact": (
        "Measured exact LP dual: ",
        "قيمة ثنائية دقيقة من حل البرمجة الخطية: ",
    ),
    "estimated": (
        "Estimated by finite difference on the integer model: ",
        "تقدير بالفرق المحدود على النموذج الصحيح: ",
    ),
    "inactive": (
        "Inactive constraint, dual is zero by complementary slackness: ",
        "قيد غير فعّال، والقيمة الثنائية تساوي صفرًا: ",
    ),
}


def describe_provenance(description: BilingualText, kind: str) -> BilingualText:
    """Prefix a unit description with how its dual value was obtained."""
    en_prefix, ar_prefix = _PROVENANCE[kind]
    return BilingualText(en=f"{en_prefix}{description.en}", ar=f"{ar_prefix}{description.ar}")


@dataclass(frozen=True)
class ElasticRow:
    """A constraint the relaxation model may violate at a weighted per-unit cost."""

    name: str
    coeffs: np.ndarray
    limit: float
    weight: float
    kind: str


@dataclass(frozen=True)
class ElasticPlan:
    """Outcome of the weighted-slack relaxation model."""

    status: SolveStatus
    slacks: dict[str, float]
    x: np.ndarray | None
    message: str


def solve_elastic(
    *,
    objective: np.ndarray,
    integrality: np.ndarray,
    lower: np.ndarray,
    upper: np.ndarray,
    hard_rows: Sequence[tuple[str, np.ndarray, float]],
    elastic_rows: Sequence[ElasticRow],
    activity_rows: Sequence[tuple[str, np.ndarray, float]] = (),
    time_limit_ms: int,
    backend: SolverBackend = SolverBackend.SCIPY_HIGHS,
) -> ElasticPlan:
    """Minimise weighted non-negative slacks on `elastic_rows` with all hard rows kept."""
    n = len(objective)
    k = len(elastic_rows)
    size = n + k

    c = np.zeros(size, dtype=float)
    for pos, row in enumerate(elastic_rows):
        c[n + pos] = row.weight

    rows: list[np.ndarray] = []
    limits: list[float] = []
    for _, coeffs, limit in hard_rows:
        rows.append(np.concatenate([np.asarray(coeffs, dtype=float), np.zeros(k)]))
        limits.append(float(limit))
    for _, coeffs, limit in activity_rows:
        rows.append(np.concatenate([np.asarray(coeffs, dtype=float), np.zeros(k)]))
        limits.append(float(limit))
    for pos, row in enumerate(elastic_rows):
        slack_col = np.zeros(k, dtype=float)
        slack_col[pos] = -1.0
        rows.append(np.concatenate([np.asarray(row.coeffs, dtype=float), slack_col]))
        limits.append(float(row.limit))

    a_ub = np.vstack(rows) if rows else np.zeros((0, size), dtype=float)
    b_ub = np.array(limits, dtype=float)
    full_integrality = np.concatenate([np.asarray(integrality, dtype=int), np.zeros(k, dtype=int)])
    full_lower = np.concatenate([np.asarray(lower, dtype=float), np.zeros(k, dtype=float)])
    full_upper = np.concatenate([np.asarray(upper, dtype=float), np.full(k, np.inf)])

    if np.any(full_integrality):
        solution = solve_milp(
            MilpSpec(
                c=c,
                integrality=full_integrality,
                lower=full_lower,
                upper=full_upper,
                a_ub=a_ub,
                b_ub=b_ub,
                row_names=tuple(name for name, _, _ in hard_rows)
                + tuple(name for name, _, _ in activity_rows)
                + tuple(row.name for row in elastic_rows),
            ),
            time_limit_ms,
            backend,
        )
        status, vector = solution.status, solution.x
        message = solution.message
    else:
        bounds: list[tuple[float, float | None]] = [
            (
                float(full_lower[i]),
                None if not math.isfinite(full_upper[i]) else float(full_upper[i]),
            )
            for i in range(size)
        ]
        solution = run_lp(
            backend=backend,
            c=c,
            a_ub=a_ub,
            b_ub=b_ub,
            bounds=bounds,
            time_limit_ms=time_limit_ms,
        )
        status, vector = solution.status, solution.x
        message = solution.message

    if vector is None or status not in {SolveStatus.OPTIMAL, SolveStatus.FEASIBLE}:
        return ElasticPlan(status, {}, None, message)

    slacks = {
        row.name: max(0.0, float(vector[n + pos])) for pos, row in enumerate(elastic_rows)
    }
    return ElasticPlan(SolveStatus.OPTIMAL, slacks, vector[:n], message)


def slack_safety_margin(limit: float) -> float:
    """Margin added to a relaxed limit so a short interior-point slack cannot fail the repair."""
    return _SLACK_SAFETY_RELATIVE * max(1.0, abs(float(limit)))


def compute_uplift_pct(baseline: float, optimal: float) -> float:
    """Percentage improvement of optimal over baseline, defined for zero baselines."""
    uplift = optimal - baseline
    if abs(baseline) > _EPS:
        return round((uplift / abs(baseline)) * 100.0, 2)
    if uplift > _EPS:
        return 100.0
    if uplift < -_EPS:
        return -100.0
    return 0.0


def floor_to_decimals(values: Sequence[float], decimals: int = 2) -> list[float]:
    """Round *down* to `decimals` places so a reported plan can never exceed a limit."""
    scale = 10.0**decimals
    return [max(0.0, float(np.floor(v * scale + 1e-9)) / scale) for v in values]


def uplift_dominates(baseline: float, optimal: float, allowance: float = 0.0) -> bool:
    """True when the reported optimum is not below the baseline beyond the plan's rounding."""
    tolerance = max(_EPS, 1e-9 * abs(baseline), allowance)
    return float(optimal) - float(baseline) >= -tolerance


def uplift_decision_variables(
    *,
    baseline_feasible: bool,
    baseline: float,
    optimal: float,
    allowance: float = 0.0,
) -> dict[str, float]:
    """Publish whether the optimum dominates the baseline and whether a drop is admissible."""
    return {
        "baseline_feasible": 1.0 if baseline_feasible else 0.0,
        "optimal_uplift_verified": 1.0
        if uplift_dominates(baseline, optimal, allowance)
        else 0.0,
        "uplift_negative_allowed": 0.0 if baseline_feasible else 1.0,
        "uplift_rounding_allowance": round(float(allowance), 6),
    }
