import { act, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

vi.mock('./App', () => ({ default: () => <p>app mounted</p> }));

it('mounts the app into #root', async () => {
  document.body.innerHTML = '<div id="root"></div>';
  await act(async () => { await import('./main'); });
  expect(screen.getByText('app mounted')).toBeTruthy();
});
