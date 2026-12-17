# Rita Studio (`apps/web`)

Bilingual (**EN LTR / AR RTL**) AI Business Decision & OR Co-Pilot built with **React 19, Vite 6, TypeScript, Tailwind CSS v4, React Router v7, TanStack Query v5, Zustand, Socket.IO, Radix UI, and Recharts**.

## Quick Start

```powershell
cd apps/web
npm install
npm run dev      # http://localhost:3000 (proxies /api & /socket.io -> http://localhost:5000)
```

## Verification Commands

```powershell
npm run typecheck
npm run lint
npm run test
npm run build
```

## Backend Integration (`Rita-Backend`)

- **API & Auth:** `/api/v1/*` with `credentials: "include"` (HttpOnly `rita_at` / `rita_rt` cookies), CSRF header `X-Rita-Client: web`, single-flight `/auth/refresh`, and Decimal strings.
- **Real-time Streaming:** Socket.IO (`chat:stream.start / chunk / done / error`, `job:completed / failed`, `notification:new`) + optional Typed SSE transport (`VITE_SSE_API_URL`) for `core/orchestrator`.
- **Interactive Demo:** Available directly from the Landing Page (`Try live demo`) or Login screen when developing without MongoDB/Backend running.
