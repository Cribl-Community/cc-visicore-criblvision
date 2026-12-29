import type { KeyboardEvent, MouseEvent } from 'react';

/** Lets Enter and Space do what a click does. Buttons and links inside keep their own action. */
export function pressable(action: () => void) {
  return {
    tabIndex: 0,
    onClick: (e: MouseEvent) => {
      if (!(e.target as Element).closest('button, select, input, a, textarea, label')) action();
    },
    onKeyDown: (e: KeyboardEvent) => {
      if (e.target !== e.currentTarget || (e.key !== 'Enter' && e.key !== ' ')) return;
      e.preventDefault();
      action();
    },
  };
}

/** The `ref` of every `<dialog>`: opens it over the page and keeps the keyboard inside. */
export const openDialog = (el: HTMLDialogElement | null) => el?.showModal();
