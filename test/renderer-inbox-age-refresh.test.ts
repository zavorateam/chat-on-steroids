import { expect, it, vi } from 'vitest';
import { inboxChat, inboxCardIds, listed, mountInbox, settle, waitFor } from './renderer-state.harness.js';

vi.mock('../src/renderer/workspace-terminal.js', () => ({ createWorkspaceTerminal: () => ({
  update: vi.fn(), show: vi.fn(), hide: vi.fn(), newTab: vi.fn(() => null), tabs: vi.fn(() => []),
  selectTab: vi.fn(), closeTab: vi.fn(), moveTab: vi.fn()
}) }));
vi.mock('../src/renderer/pet.js', () => ({ initPet: () => Object.assign(() => {}, { toggle: () => {}, isVisible: () => false }) }));

it('refreshes Inbox ages in place while visible and stops outside Inbox or when Chat is hidden', async () => {
  const now = Date.now();
  const clock = vi.spyOn(Date, 'now').mockReturnValue(now);
  let hideChat: (() => void) | undefined;
  const restoreSpies: Array<() => void> = [];

  try {
    const mounted = await mountInbox({
      listSessions: async () => listed([inboxChat('quiet', { updatedAt: now - 29_000 })])
    });
    const doc = mounted.window.document;
    await waitFor(() => expect(inboxCardIds(doc)).toEqual(['quiet']));
    const row = doc.querySelector<HTMLElement>('#chatList .sess[data-id="quiet"]')!;
    const age = row.querySelector<HTMLElement>('.sess-age')!;
    expect(age.textContent).toBe('now');

    const chat = await import('../src/renderer/chat.js');
    hideChat = () => chat.chatVisible(false);
    chat.chatVisible(false);

    let tick: (() => void) | undefined;
    let nextTimerId = 700;
    const setInterval = vi.spyOn(mounted.window, 'setInterval').mockImplementation(((handler: TimerHandler) => {
      tick = handler as () => void;
      return nextTimerId++;
    }) as typeof mounted.window.setInterval);
    restoreSpies.push(() => setInterval.mockRestore());
    const clearInterval = vi.spyOn(mounted.window, 'clearInterval');
    restoreSpies.push(() => clearInterval.mockRestore());

    chat.chatVisible(true);
    expect(setInterval).toHaveBeenCalledTimes(1);
    expect(tick).toBeTypeOf('function');

    clock.mockReturnValue(now + 31_000);
    tick!();
    expect(age.textContent).toBe('1m');
    expect(row.querySelector('.sess-age')).toBe(age);
    expect(doc.querySelector('#chatList .sess[data-id="quiet"]')).toBe(row);

    expect(setInterval).toHaveBeenCalledWith(expect.any(Function), 30_000);

    // Leaving Inbox must stop the active timer even while Chat remains visible.
    const projects = structuredClone(mounted.state);
    projects.config.ui.appearance.sidebarLayout = 'projects';
    mounted.push(projects);
    await settle();
    expect(clearInterval).toHaveBeenCalledWith(700);
    expect(setInterval).toHaveBeenCalledTimes(1);

    // Returning to Inbox starts a fresh timer; hiding Chat stops that timer too.
    const inbox = structuredClone(projects);
    inbox.config.ui.appearance.sidebarLayout = 'inbox';
    mounted.push(inbox);
    await settle();
    expect(setInterval).toHaveBeenCalledTimes(2);
    expect(setInterval).toHaveBeenLastCalledWith(expect.any(Function), 30_000);

    chat.chatVisible(false);
    expect(clearInterval).toHaveBeenCalledWith(701);
  } finally {
    hideChat?.();
    for (const restore of restoreSpies.reverse()) restore();
    clock.mockRestore();
  }
});

it('keeps Inbox age labels bound to ui() so a language change rewrites the aged text', async () => {
  const now = Date.now();
  const clock = vi.spyOn(Date, 'now').mockReturnValue(now);
  let hideChat: (() => void) | undefined;
  let calls = 0;
  const restoreSpies: Array<() => void> = [];
  try {
    const mounted = await mountInbox({
      listSessions: async () => listed([inboxChat('quiet', { updatedAt: now - 29_000 })])
    });
    const doc = mounted.window.document;
    await waitFor(() => expect(inboxCardIds(doc)).toEqual(['quiet']));
    const row = doc.querySelector<HTMLElement>('#chatList .sess[data-id="quiet"]')!;
    const age = row.querySelector<HTMLElement>('.sess-age')!;
    expect(age.textContent).toBe('now');

    const chat = await import('../src/renderer/chat.js');
    hideChat = () => chat.chatVisible(false);
    chat.chatVisible(false);
    let tick: (() => void) | undefined;
    const setInterval = vi.spyOn(mounted.window, 'setInterval').mockImplementation(((handler: TimerHandler) => {
      tick = handler as () => void;
      return 700 + calls++;
    }) as typeof mounted.window.setInterval);
    restoreSpies.push(() => setInterval.mockRestore());
    chat.chatVisible(true);

    // The timer paints a real age ("1m") through ui(); then a language change must re-read the binding
    // and show the age in the new language instead of keeping the old text (review 2026-12-17).
    await settle();
    const aged = doc.querySelector<HTMLElement>('#chatList .sess[data-id="quiet"] .sess-age')!;
    clock.mockReturnValue(now + 31_000);
    tick!();
    expect(aged.textContent).toBe('1m');
    const { setLanguage } = await import('../src/renderer/i18n.js');
    setLanguage('ru');
    expect(aged.textContent).toBe('1 мин');
    setLanguage('de');
    expect(aged.textContent).toBe('1 min');
    setLanguage('en');
    expect(aged.textContent).toBe('1m');
  } finally {
    hideChat?.();
    for (const restore of restoreSpies.reverse()) restore();
    clock.mockRestore();
  }
});
