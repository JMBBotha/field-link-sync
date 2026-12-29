/** Chat stickiness for Mandy's overlay. */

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
