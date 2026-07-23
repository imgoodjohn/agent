import { vi } from 'vitest';

let chatOverride: any = null;
let transcriptionOverride: any = null;

export const setChatCompletion = (value: any) => {
  chatOverride = value;
};

export const setTranscription = (value: any) => {
  transcriptionOverride = value;
};

export const resetOpenAIMocks = () => {
  chatOverride = null;
  transcriptionOverride = null;
};

function detectLanguageFromPrompt(messages: any[]) {
  const text = messages.map((m) => m.content).join(' ');
  if (/Olá|tudo bem|português|pt/i.test(text)) return 'pt';
  if (/你好|中文|zh/i.test(text)) return 'zh';
  if (/Hola|español|es/i.test(text)) return 'es';
  if (/Bonjour|français|fr/i.test(text)) return 'fr';
  if (/Hallo|Deutsch|de/i.test(text)) return 'de';
  return 'en';
}

function buildDefaultChatResponse(messages: any[]) {
  const prompt = messages.map((m) => m.content).join('\n');

  if (prompt.toLowerCase().includes('translate these')) {
    const targetMatch = prompt.match(/to\s+([a-zA-Z-]+)/i);
    const target = targetMatch ? targetMatch[1] : 'en';
    const count = (prompt.match(/^\d+\./gm) || []).length || 1;
    return {
      choices: [
        {
          message: {
            content: JSON.stringify(
              Array.from({ length: count }, () => ({
                translation: `translated-to-${target}`,
                confidence: 0.92,
              }))
            ),
          },
        },
      ],
    };
  }

  if (prompt.toLowerCase().includes('translate')) {
    const targetMatch = prompt.match(/translate.*to\s+([a-zA-Z-]+)/i);
    const target = targetMatch ? targetMatch[1] : 'en';
    return {
      choices: [
        {
          message: {
            content: JSON.stringify({
              translation: `translated-to-${target}`,
              confidence: 0.92,
            }),
          },
        },
      ],
    };
  }

  if (prompt.toLowerCase().includes('detect')) {
    return {
      choices: [{ message: { content: detectLanguageFromPrompt(messages) } }],
    };
  }

  // Default chat response for generic prompts
  return {
    choices: [
      {
        message: {
          content: JSON.stringify({
            message: 'Mock AI response',
            message_zh: '模拟AI回复',
            intent: 'inquiry',
            confidence: 0.85,
            suggested_tags: [],
            requires_human: false,
          }),
        },
      },
    ],
  };
}

class MockOpenAI {
  chat = {
    completions: {
      create: vi.fn(async (args: any) => chatOverride ?? buildDefaultChatResponse(args.messages)),
    },
  };

  audio = {
    transcriptions: {
      create: vi.fn(async () => transcriptionOverride ?? {
        text: 'Hello world',
        language: 'en',
        segments: [{ no_speech_prob: 0.05 }],
      }),
    },
  };

  constructor(_options: any) {}
}

export default MockOpenAI;
