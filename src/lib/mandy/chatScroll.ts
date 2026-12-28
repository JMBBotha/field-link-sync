/** Chat stickiness and orb parallax for Mandy's overlay. */

export const CHAT_NEAR_BOTTOM_PX = 80;

export function chatDistanceFromBottom(el: { scrollHeight: number; scrollTop: number; clientHeight: number }): number {
  return el.scrollHeight - el.scrollTop - el.clientHeight;
}

export function shouldStickChatToBottom(distance: number, near = CHAT_NEAR_BOTTOM_PX): boolean {
  return distance <= near;
}

/** Pause when the user scrolls up; resume near the bottom or when a new turn starts. */
export function nextChatStick(input: { stick: boolean; distance: number; userScroll: boolean; newTurn: boolean }): boolean {
  if (input.newTurn) return true;
  if (input.userScroll) return shouldStickChatToBottom(input.distance);
  return input.stick;
}

export function orbParallax(scrollTop: number, reducedMotion: boolean): { scale: number; shift: number; fade: number } {
  if (reducedMotion) return { scale: 1, shift: 0, fade: 0.72 };
  const t = Math.min(1, Math.max(0, scrollTop / 240));
  return {
    scale: 1 - t * 0.22,
    shift: t * 12,
    fade: 0.5 + t * 0.38,
  };
}
