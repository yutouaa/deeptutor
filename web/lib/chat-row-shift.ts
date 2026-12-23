/**
 * 长对话里远处的回答先按估计的高度占位，之后一条条量准（features/chat/messages/useOffscreenRows.ts）。
 * 量的时候滚动位置要跟着挪，这两个名字让关心滚动的地方知道：那不是人在滚。
 */

/** 挪滚动位置的同时在滚动区上发出的事件，`detail` 是挪了多少像素。 */
export const ROWS_SHIFTED = "chat-rows-shifted";

/** 还有没量准的行时，滚动区上带着这个属性。 */
export const ROWS_UNSETTLED = "data-chat-rows-unsettled";
