import { vi } from 'vitest';

const sendMailMock = vi.fn().mockResolvedValue({ messageId: 'mock-message-id' });
const createTransportMock = vi.fn(() => ({ sendMail: sendMailMock }));

export default {
  createTransport: createTransportMock,
};

export { createTransportMock, sendMailMock };
