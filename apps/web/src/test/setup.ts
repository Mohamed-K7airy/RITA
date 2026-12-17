import "@testing-library/jest-dom/vitest";

// Silence jsdom unimplemented canvas warning during LandingPage tests
Object.defineProperty(HTMLCanvasElement.prototype, "getContext", {
  value: () => null,
});
