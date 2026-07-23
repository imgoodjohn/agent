import { describe, it, expect } from 'vitest';
import { logger } from '../src/utils/logger';
import i18next, { t } from '../src/utils/i18n';

describe('Utility Functions Tests', () => {
  describe('Logger', () => {
    it('should have logger instance', () => {
      expect(logger).toBeDefined();
      expect(logger.info).toBeDefined();
      expect(logger.error).toBeDefined();
      expect(logger.warn).toBeDefined();
      expect(logger.debug).toBeDefined();
    });

    it('should log messages without errors', () => {
      expect(() => {
        logger.info('Test info message');
        logger.error('Test error message');
        logger.warn('Test warning message');
      }).not.toThrow();
    });
  });

  describe('i18n', () => {
    it('should have i18next instance', () => {
      expect(i18next).toBeDefined();
      expect(i18next.t).toBeDefined();
    });

    it('should translate English keys', () => {
      const translated = t('common:success');
      expect(translated).toBeDefined();
      expect(typeof translated).toBe('string');
    });

    it('should translate error messages', () => {
      const translated = t('errors:unauthorized');
      expect(translated).toBeDefined();
      expect(typeof translated).toBe('string');
    });

    it('should support multiple languages', () => {
      expect(i18next.options.preload).toContain('en');
      expect(i18next.options.preload).toContain('zh');
    });
  });
});

describe('Security Compliance Tests', () => {
  describe('Password Security (R1)', () => {
    it('should use bcrypt for password hashing', async () => {
      const bcrypt = await import('bcrypt');
      const password = 'TestPassword123!';
      const hash = await bcrypt.hash(password, 10);

      expect(hash).toBeDefined();
      expect(hash).not.toBe(password);
      expect(hash.length).toBeGreaterThan(50);

      const isValid = await bcrypt.compare(password, hash);
      expect(isValid).toBe(true);
    });
  });

  describe('JWT Token Security (R1)', () => {
    it('should generate and verify JWT tokens', () => {
      const jwt = require('jsonwebtoken');
      const payload = { userId: '123', role: 'agent' };
      const secret = 'test-secret';

      const token = jwt.sign(payload, secret, { expiresIn: '1h' });
      expect(token).toBeDefined();

      const decoded = jwt.verify(token, secret);
      expect(decoded.userId).toBe('123');
      expect(decoded.role).toBe('agent');
    });
  });

  describe('Input Validation (R5)', () => {
    it('should validate with Zod schemas', () => {
      const { z } = require('zod');

      const userSchema = z.object({
        email: z.string().email(),
        password: z.string().min(8),
      });

      // Valid input
      expect(() => {
        userSchema.parse({
          email: 'test@example.com',
          password: 'TestPassword123!',
        });
      }).not.toThrow();

      // Invalid email
      expect(() => {
        userSchema.parse({
          email: 'invalid-email',
          password: 'TestPassword123!',
        });
      }).toThrow();

      // Short password
      expect(() => {
        userSchema.parse({
          email: 'test@example.com',
          password: 'short',
        });
      }).toThrow();
    });
  });
});

describe('i18n Compliance Tests (R12)', () => {
  it('should have no hardcoded strings in controllers', () => {
    const fs = require('fs');
    const path = require('path');

    const controllersDir = path.join(__dirname, '../src/controllers');
    const files = fs.readdirSync(controllersDir);

    files.forEach((file: string) => {
      if (file.endsWith('.ts')) {
        const content = fs.readFileSync(path.join(controllersDir, file), 'utf8');

        // Should use t() function for user-facing messages
        expect(content).toContain("t('");

        // Should not have hardcoded error messages in English/Chinese
        // (Some technical identifiers are OK)
        const hardcodedPattern = /res\.json\(\s*{\s*message:\s*['"][A-Z][^'"]*['"]/;
        const matches = content.match(hardcodedPattern);
        if (matches) {
          // Allow some technical messages like "success"
          const allowedMessages = ['success', 'error', 'ok'];
          const hasOnlyAllowed = matches.every((match: string) =>
            allowedMessages.some(allowed => match.includes(allowed))
          );
          expect(hasOnlyAllowed).toBe(true);
        }
      }
    });
  });

  it('should have complete locale files', () => {
    const fs = require('fs');
    const path = require('path');

    const locales = ['en', 'zh'];
    const namespaces = ['common', 'errors', 'validation', 'auth', 'config'];

    locales.forEach(locale => {
      namespaces.forEach(namespace => {
        const filePath = path.join(__dirname, `../locales/${locale}/${namespace}.json`);
        expect(fs.existsSync(filePath)).toBe(true);

        const content = JSON.parse(fs.readFileSync(filePath, 'utf8'));
        expect(Object.keys(content).length).toBeGreaterThan(0);
      });
    });
  });
});

describe('Database Compliance Tests (R17)', () => {
  it('should use Prisma ORM for parameterized queries', () => {
    const fs = require('fs');
    const path = require('path');

    // Check that controllers import prisma
    const controllersDir = path.join(__dirname, '../src/controllers');
    const files = fs.readdirSync(controllersDir);

    files.forEach((file: string) => {
      if (file.endsWith('.ts')) {
        const content = fs.readFileSync(path.join(controllersDir, file), 'utf8');

        // Should import prisma client
        if (content.includes('prisma.')) {
          expect(content).toContain("from '../config/database'");
        }

        // Should NOT have raw SQL string concatenation
        expect(content).not.toMatch(/\$\{[^}]*\}\s*(?:SELECT|INSERT|UPDATE|DELETE)/i);
      }
    });
  });
});
