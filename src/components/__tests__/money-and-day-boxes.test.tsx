/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DayField, TextField } from '@/components/ScreenKitForms';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function Amount({ start = '' }: { start?: string }) {
  const [value, setValue] = useState(start);
  return <TextField label="Amount" value={value} onChange={setValue} money />;
}
const amount = () => screen.getByLabelText('Amount') as HTMLInputElement;
/** One key: the box as the browser leaves it, with "|" where the caret is. */
const key = (marked: string, inputType = 'insertText') => {
  const [left = '', right = ''] = marked.split('|');
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(amount(), left + right);
  amount().setSelectionRange(left.length, left.length);
  fireEvent(amount(), new InputEvent('input', { bubbles: true, inputType }));
};
const shown = () => `${amount().value.slice(0, amount().selectionStart!)}|${amount().value.slice(amount().selectionStart!)}`;

describe('a money box', () => {
  it('shows its commas while it is typed in, with the caret where the reader left it', () => {
    render(<Amount start="1,234" />);
    key('15|,234');
    expect(shown()).toBe('15|,234');
    key('156|,234');
    expect(shown()).toBe('156|,234');
    key('1567|,234');
    expect(shown()).toBe('1,567|,234');
  });
  it('steps past a comma with Backspace and with Delete, though the amount is the same', () => {
    render(<Amount start="1,234" />);
    key('1|234', 'deleteContentBackward');
    expect(shown()).toBe('1|,234');
    key('1|234', 'deleteContentForward');
    expect(shown()).toBe('1,|234');
  });
  it('leaves a box that is not money as it is typed', () => {
    const heard = vi.fn();
    render(<TextField label="Shares" value="" onChange={heard} />);
    fireEvent.change(screen.getByLabelText('Shares'), { target: { value: '1000' } });
    expect(heard).toHaveBeenCalledWith('1000');
  });
});

describe('a day box', () => {
  const show = (props: Partial<Parameters<typeof DayField>[0]> = {}) => {
    render(<DayField label="By" value="" onChange={() => {}} {...props} />);
    return screen.getByLabelText('By') as HTMLInputElement;
  };
  const mouse = (fine: boolean) => vi.stubGlobal('matchMedia', () => ({ matches: fine }));

  it('asks for a day, then writes out the one chosen', () => {
    show();
    expect(document.body.textContent).toContain('Choose a day');
    cleanup();
    show({ value: '2034-06-15' });
    expect(document.body.textContent).toContain('15 Jun 2034');
  });
  it('opens the calendar from a press anywhere on it with a mouse, and leaves a finger to the phone', () => {
    const box = show();
    const open = vi.fn();
    box.showPicker = open;
    mouse(false);
    fireEvent.click(box);
    expect(open).not.toHaveBeenCalled();
    mouse(true);
    fireEvent.click(box);
    expect(open).toHaveBeenCalledTimes(1);
  });
  it('still works in a browser that cannot be asked to open one', () => {
    const box = show();
    mouse(true);
    box.showPicker = () => { throw new Error('not allowed'); };
    expect(() => fireEvent.click(box)).not.toThrow();
  });
  it('says when a day was left half typed', () => {
    const onLeave = vi.fn();
    const box = show({ onLeave });
    Object.defineProperty(box, 'validity', { configurable: true, value: { badInput: true } });
    fireEvent.blur(box);
    expect(onLeave).toHaveBeenLastCalledWith(true);
  });
  it('ties what is wrong to the box', () => {
    const box = show({ error: 'Choose a later day.' });
    expect(box.getAttribute('aria-invalid')).toBe('true');
    expect(document.getElementById(box.getAttribute('aria-describedby')!)!.textContent).toBe('Choose a later day.');
  });
});
