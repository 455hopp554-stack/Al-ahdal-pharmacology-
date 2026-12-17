import { formatEnglishAroundCursor, formatEnglishMedicalText } from './englishAutoCap';

type TextInputLike = HTMLInputElement | HTMLTextAreaElement;

const ALLOWED_INPUT_TYPES = new Set(['', 'text', 'search']);
const SKIPPED_INPUT_MODES = new Set(['numeric', 'decimal', 'tel', 'url', 'email']);

const composingTargets = new WeakSet<EventTarget>();
let isInstalled = false;
let isApplyingSyntheticInput = false;

function getNativeValueSetter(el: TextInputLike): ((val: string) => void) | null {
  const proto =
    el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  const desc = Object.getOwnPropertyDescriptor(proto, 'value');
  return desc?.set ? (val: string) => desc.set!.call(el, val) : null;
}

function isEligibleTextControl(target: EventTarget | null): target is TextInputLike {
  if (!target) return false;
  if (!(target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement)) {
    return false;
  }
  if (target.readOnly || target.disabled) return false;
  if (target.dataset.noAutocap === 'true') return false;
  if (target.closest('[data-no-autocap="true"]')) return false;

  if (target instanceof HTMLInputElement) {
    const type = (target.type || '').toLowerCase();
    if (!ALLOWED_INPUT_TYPES.has(type)) return false;
  }

  const inputMode = (target.inputMode || target.getAttribute('inputmode') || '').toLowerCase();
  if (SKIPPED_INPUT_MODES.has(inputMode)) return false;

  const autoCapAttr = (target.getAttribute('autocapitalize') || '').toLowerCase();
  if (autoCapAttr === 'none' || autoCapAttr === 'off') return false;

  return true;
}

function safeSetCaret(el: TextInputLike, pos: number): void {
  try {
    const clamped = Math.max(0, Math.min(pos, el.value.length));
    el.setSelectionRange(clamped, clamped);
  } catch {
    // Some specialized inputs may throw on setSelectionRange
  }
}

function applyNativeFormattedValue(el: TextInputLike, nextValue: string, nextCursor: number | null): boolean {
  if (el.value === nextValue) return false;
  const nativeSetter = getNativeValueSetter(el);
  if (nativeSetter) {
    nativeSetter(nextValue);
  } else {
    el.value = nextValue;
  }
  if (nextCursor !== null) {
    safeSetCaret(el, nextCursor);
  }
  return true;
}

/**
 * Installs lightweight global capture-phase English auto-capitalization listeners
 * for all standard <input> and <textarea> controls without touching RichTextEditor
 * contentEditable nodes (which handle Text-node-level formatting internally).
 *
 * Uses the native prototype `.value` setter BEFORE React's delegated bubble handler runs
 * so React's internal `_valueTracker` still detects the change and commits the formatted
 * string to controlled component state with zero cursor jumps.
 */
export function installGlobalEnglishAutoCapListeners(): () => void {
  if (typeof document === 'undefined' || isInstalled) {
    return () => {};
  }
  isInstalled = true;

  const handleCompositionStart = (e: CompositionEvent) => {
    if (!isEligibleTextControl(e.target)) return;
    composingTargets.add(e.target);
  };

  const handleCompositionEnd = (e: CompositionEvent) => {
    const target = e.target;
    if (!isEligibleTextControl(target)) return;
    composingTargets.delete(target);

    const cursor = target.selectionStart ?? target.value.length;
    const res = formatEnglishAroundCursor(target.value, cursor, 'insertCompositionText');
    target.dataset.autocapDirty = '1';

    if (res.changed && applyNativeFormattedValue(target, res.value, res.cursorPos)) {
      isApplyingSyntheticInput = true;
      try {
        target.dispatchEvent(new Event('input', { bubbles: true }));
      } finally {
        isApplyingSyntheticInput = false;
      }
    }
  };

  const handleInputCapture = (e: Event) => {
    if (isApplyingSyntheticInput) return;
    const target = e.target;
    if (!isEligibleTextControl(target)) return;

    const inputEvt = e as InputEvent;
    if (inputEvt.isComposing || composingTargets.has(target)) return;

    const inputType = typeof inputEvt.inputType === 'string' ? inputEvt.inputType : undefined;
    if (inputType && inputType.startsWith('delete')) {
      target.dataset.autocapDirty = '1';
      return;
    }

    target.dataset.autocapDirty = '1';

    const selStart = target.selectionStart;
    const selEnd = target.selectionEnd;
    // Only format when selection is collapsed or standard single caret
    if (selStart !== null && selEnd !== null && selStart !== selEnd) {
      return;
    }

    const cursor = selStart ?? target.value.length;
    const res = formatEnglishAroundCursor(target.value, cursor, inputType);
    if (res.changed) {
      applyNativeFormattedValue(target, res.value, res.cursorPos);
    }
  };

  const handleFocusOut = (e: FocusEvent) => {
    const target = e.target;
    if (!isEligibleTextControl(target)) return;
    if (target.dataset.autocapDirty !== '1') return;
    delete target.dataset.autocapDirty;

    const formatted = formatEnglishMedicalText(target.value);
    if (formatted !== target.value) {
      if (applyNativeFormattedValue(target, formatted, null)) {
        isApplyingSyntheticInput = true;
        try {
          target.dispatchEvent(new Event('input', { bubbles: true }));
        } finally {
          isApplyingSyntheticInput = false;
        }
      }
    }
  };

  document.addEventListener('compositionstart', handleCompositionStart, true);
  document.addEventListener('compositionend', handleCompositionEnd, true);
  document.addEventListener('input', handleInputCapture, true);
  document.addEventListener('focusout', handleFocusOut, true);

  return () => {
    document.removeEventListener('compositionstart', handleCompositionStart, true);
    document.removeEventListener('compositionend', handleCompositionEnd, true);
    document.removeEventListener('input', handleInputCapture, true);
    document.removeEventListener('focusout', handleFocusOut, true);
    isInstalled = false;
  };
}
