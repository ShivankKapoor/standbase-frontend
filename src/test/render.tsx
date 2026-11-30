/* eslint-disable react-refresh/only-export-components -- test helper, never hot-reloaded */
import { render } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { AuthProvider } from '../context/AuthContext';

/** Shows where the app navigated to, so tests can assert on it. */
function Location() {
  const { pathname, state } = useLocation();
  return <output data-testid="location" data-state={JSON.stringify(state)}>{pathname}</output>;
}

interface Options {
  /** Route pattern the component is mounted at. */
  path?: string;
  entry?: string | { pathname: string; state?: unknown };
  history?: string[];
}

export function renderAt(ui: React.ReactNode, { path = '*', entry = '/', history = [] }: Options = {}) {
  const view = render(
    <MemoryRouter initialEntries={[...history, entry]} initialIndex={history.length}>
      <AuthProvider>
        <Routes>
          <Route path={path} element={ui} />
          {path !== '*' && <Route path="*" element={null} />}
        </Routes>
        <Location />
      </AuthProvider>
    </MemoryRouter>,
  );
  return { ...view, user: userEvent.setup() };
}
