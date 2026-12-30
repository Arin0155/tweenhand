/** The outline of a pointer whose tip is its top left corner. */
export const CURSOR = { path: 'M0 0L0 34L8.5 26.500L14 39L20 36.400L14.600 24.300L25.500 24Z', width: 25.5, height: 39 }
/** A ready pointer layer, turning and scaling about its tip. */
export const cursorShape = (more: { id: string; transform?: object } & Record<string, unknown>) => ({
  type: 'shape', name: 'Cursor', shape: 'path', ...CURSOR, fill: { kind: 'solid', color: '#111114' }, stroke: { width: 2.5, color: '#ffffff' }, ...more, transform: { anchorX: 0, anchorY: 0, ...more.transform },
})
