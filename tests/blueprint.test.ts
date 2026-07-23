import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';

describe('Requirement Analysis and Technical Blueprint', () => {
  const blueprint = readFileSync(
    join(__dirname, '../docs/TECHNICAL_BLUEPRINT.md'),
    'utf-8'
  );
  const aiService = readFileSync(
    join(__dirname, '../src/services/ai/aiService.ts'),
    'utf-8'
  );
  const settings = readFileSync(
    join(__dirname, '../src/routes/settings.routes.ts'),
    'utf-8'
  );

  it('should require OpenAI SDK and remove Ollama', () => {
    expect(blueprint).toContain('OpenAI SDK');
    // Allow the explicit "no Ollama" statement; otherwise no Ollama references
    const stripped = blueprint.toLowerCase().replace(/不需要\s+ollama/g, '');
    expect(stripped).not.toContain('ollama');
    expect(aiService).toContain("import OpenAI from 'openai'");
    expect(aiService).toContain('chat.completions.create');
  });

  it('should describe backend-managed credentials', () => {
    expect(blueprint).toContain('AiConfig');
    expect(blueprint).toContain('SystemConfig');
    expect(blueprint).toContain('ExternalApiConfig');
    expect(blueprint).toContain('凭据后台配置');
    expect(settings).toContain('apiKey');
    expect(settings).toContain('apiUrl');
    expect(settings).toContain('modelName');
    expect(settings).toContain('provider');
  });

  it('should define tri-pane inbox UI', () => {
    expect(blueprint).toContain('三栏实时收件箱');
    expect(blueprint).toContain('左侧 Sider');
    expect(blueprint).toContain('中间 Content');
    expect(blueprint).toContain('右侧 Sider');
    expect(blueprint).toContain('Ant Design Layout');
  });

  it('should define the required tool calls', () => {
    const requiredTools = [
      'search_products',
      'create_order',
      'add_customer_tag',
      'update_customer_tag',
      'delete_customer_tag',
      'list_customer_tags',
      'list_product_tags',
      'search_external_network',
    ];
    for (const tool of requiredTools) {
      expect(blueprint).toContain(tool);
    }
  });

  it('should defer RAG knowledge base search', () => {
    expect(blueprint).toContain('RAG');
    expect(blueprint).toContain('暂缓');
  });

  it('should enforce context isolation and no default tags in prompt', () => {
    expect(blueprint).toContain('Context Isolation');
    expect(blueprint).toContain('No Default Tags in Prompt');
    expect(blueprint).toContain('list_customer_tags');
  });

  it('should include multi-keyword product search and external network search', () => {
    expect(blueprint).toContain('多关键词搜索产品');
    expect(blueprint).toContain('外部 API');
    expect(blueprint).toContain('search_external_network');
  });
});
