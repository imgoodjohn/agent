export const MAX_MESSAGE_CONTENT_LENGTH = 10000;
export const MAX_CONVERSATION_MESSAGES = 1000;

export function validateMessageContent(content: unknown): string | null {
  if (typeof content !== 'string') return null;
  if (content.length > MAX_MESSAGE_CONTENT_LENGTH) {
    return `Message content exceeds ${MAX_MESSAGE_CONTENT_LENGTH} characters`;
  }
  return null;
}

export function trimConversationMessages(messages: unknown[]): unknown[] {
  if (!Array.isArray(messages)) return [];
  return messages.slice(-MAX_CONVERSATION_MESSAGES);
}
