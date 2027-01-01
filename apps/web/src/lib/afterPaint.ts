/**
 * Runs `task` once the browser has painted the next frame.
 *
 * For setup that has to measure the page. Measuring while the page is still
 * loading makes the browser lay all of it out on the spot, inside the script:
 * on a phone that one task was most of an article's blocking time, and a tap
 * during it waits. After the paint the layout is already there to read.
 */
export function afterPaint(task: () => void): void {
  requestAnimationFrame(() => setTimeout(task));
}
