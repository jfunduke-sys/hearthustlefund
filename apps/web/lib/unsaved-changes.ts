const dirtyGuards = new Set<object>();

export const UNSAVED_CHANGES_MESSAGE =
  "Your changes have not been saved. Leave this page?";

export function setGuardDirty(token: object, dirty: boolean) {
  if (dirty) dirtyGuards.add(token);
  else dirtyGuards.delete(token);
}

export function hasUnsavedChanges(): boolean {
  return dirtyGuards.size > 0;
}

export function confirmUnsavedLeave(
  message = UNSAVED_CHANGES_MESSAGE
): boolean {
  if (!hasUnsavedChanges()) return true;
  return window.confirm(message);
}
