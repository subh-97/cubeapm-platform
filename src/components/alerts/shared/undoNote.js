/**
 * What a toast says once its Undo has been pressed: nothing, or that the item
 * was left alone. `undone` is what the store's undo returned: false when somebody
 * has changed the item since, whose edit then stands (utils/alerts/store.js).
 *
 *   onUndo={() => setToast(undoNote(undo()))}
 */
export const undoNote = undone => (undone === false ? 'Not undone: it has been changed since.' : null)
