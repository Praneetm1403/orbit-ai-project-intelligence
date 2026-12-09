import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { Modal } from './Modal';
import { TabPanel, Tabs } from './ui';

const VIEWS = [
  { id: 'board', label: 'Board' },
  { id: 'table', label: 'Table' },
  { id: 'graph', label: 'Graph' },
] as const;

function TabsHarness() {
  const [view, setView] = useState<(typeof VIEWS)[number]['id']>('board');
  return (
    <>
      <Tabs label="Project view" idPrefix="t" items={VIEWS} value={view} onChange={setView} />
      <TabPanel idPrefix="t" value={view}>
        <p>Showing {view}</p>
      </TabPanel>
    </>
  );
}

describe('Tabs (keyboard)', () => {
  it('is a single Tab stop, on the selected tab', () => {
    render(<TabsHarness />);
    const tabs = screen.getAllByRole('tab');
    expect(tabs.map((t) => t.tabIndex)).toEqual([0, -1, -1]);
    expect(screen.getByRole('tabpanel', { name: 'Board' })).toHaveTextContent('Showing board');
  });

  it('moves with the arrow keys, wrapping around, and Home/End', () => {
    render(<TabsHarness />);
    const board = screen.getByRole('tab', { name: 'Board' });
    board.focus();

    fireEvent.keyDown(board, { key: 'ArrowRight' });
    expect(screen.getByRole('tab', { name: 'Table' })).toHaveFocus();
    expect(screen.getByRole('tab', { name: 'Table' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tabpanel', { name: 'Table' })).toHaveTextContent('Showing table');

    fireEvent.keyDown(document.activeElement!, { key: 'ArrowLeft' });
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowLeft' }); // wraps to the last tab
    expect(screen.getByRole('tab', { name: 'Graph' })).toHaveFocus();

    fireEvent.keyDown(document.activeElement!, { key: 'Home' });
    expect(screen.getByRole('tab', { name: 'Board' })).toHaveFocus();
    fireEvent.keyDown(document.activeElement!, { key: 'End' });
    expect(screen.getByRole('tab', { name: 'Graph' })).toHaveFocus();
  });
});

function ModalHarness({ unmountOnClose }: { unmountOnClose: boolean }) {
  const [open, setOpen] = useState(false);
  const modal = (
    <Modal open={open} title="New project" onClose={() => setOpen(false)}>
      <input aria-label="Name" />
    </Modal>
  );
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        New project
      </button>
      {/* Some screens render the dialog only while it's open (the task editor does). */}
      {unmountOnClose ? (open ? modal : null) : modal}
    </>
  );
}

describe('Modal (keyboard)', () => {
  it.each([false, true])(
    'gives focus back to the button that opened it (unmounted on close: %s)',
    (unmountOnClose) => {
      render(<ModalHarness unmountOnClose={unmountOnClose} />);
      const opener = screen.getByRole('button', { name: 'New project' });
      opener.focus();
      fireEvent.click(opener);
      screen.getByRole('textbox', { name: 'Name' }).focus(); // the user moves into the form

      fireEvent.click(screen.getByRole('button', { name: 'Close' }));

      expect(screen.queryByRole('textbox', { name: 'Name' })).not.toBeInTheDocument();
      expect(opener).toHaveFocus();
    },
  );
});
