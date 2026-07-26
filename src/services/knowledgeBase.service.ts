import prisma from '../config/database';
import { AIService } from './ai/aiService';

export interface CreateDocumentInput {
  title: string;
  content: string;
  type?: string;
  category?: string;
  tags?: string[];
  sourceUrl?: string;
  status?: string;
  chunkSize?: number;
  chunkOverlap?: number;
}

export interface SearchOptions {
  query: string;
  type?: string;
  category?: string;
  status?: string;
  limit?: number;
  minScore?: number;
  includeArchived?: boolean;
}

export interface SearchResult {
  chunkId: string;
  content: string;
  chunkIndex: number;
  score: number;
  document: {
    id: string;
    title: string;
    type: string;
    category?: string | null;
    tags: string[];
    sourceUrl?: string | null;
  };
}

export class KnowledgeBaseService {
  private aiService = new AIService('chat');
  private embeddingAvailable: boolean | null = null;

  // 简单滑窗分块
  chunkText(text: string, chunkSize = 1000, overlap = 200): string[] {
    const clean = text.replace(/\r\n/g, '\n').trim();
    if (!clean) return [];
    if (clean.length <= chunkSize) return [clean];

    const paragraphs = clean.split(/\n{2,}/).filter((p) => p.trim());
    const chunks: string[] = [];
    let current = '';

    for (const para of paragraphs) {
      if (current && current.length + para.length + 1 > chunkSize) {
        chunks.push(current.trim());
        const prev = current;
        current = para;
        if (overlap > 0 && prev.length > overlap) {
          current = prev.slice(-overlap) + '\n\n' + para;
        }
      } else {
        current = current ? current + '\n\n' + para : para;
      }
    }
    if (current && !chunks.includes(current.trim())) {
      chunks.push(current.trim());
    }
    return chunks;
  }

  private vectorToString(vector: number[]): string {
    return `[${vector.join(',')}]`;
  }

  async createDocument(input: CreateDocumentInput) {
    const {
      title,
      content,
      type = 'knowledge',
      category,
      tags = [],
      sourceUrl,
      status = 'active',
      chunkSize = 1000,
      chunkOverlap = 200,
    } = input;

    const document = await prisma.knowledgeBaseDocument.create({
      data: {
        title,
        content,
        type,
        category,
        tags,
        sourceUrl,
        status,
        chunkSize,
        chunkOverlap,
      },
    });

    try {
      await this.indexDocument(document, chunkSize, chunkOverlap);
    } catch (error) {
      await prisma.knowledgeBaseDocument.delete({ where: { id: document.id } });
      throw error;
    }

    return prisma.knowledgeBaseDocument.findUnique({ where: { id: document.id } });
  }

  async updateDocument(id: string, input: Partial<CreateDocumentInput>) {
    const existing = await prisma.knowledgeBaseDocument.findUnique({ where: { id } });
    if (!existing) throw new Error('Document not found');

    const data: any = { ...input };
    if (input.content !== undefined) {
      data.lastIndexedAt = null;
    }

    const document = await prisma.knowledgeBaseDocument.update({
      where: { id },
      data,
    });

    if (input.content !== undefined || input.chunkSize !== undefined || input.chunkOverlap !== undefined) {
      await this.indexDocument(document, document.chunkSize, document.chunkOverlap);
    }

    return document;
  }

  async deleteDocument(id: string) {
    await prisma.knowledgeBaseDocument.delete({ where: { id } });
  }

  async getDocument(id: string) {
    return prisma.knowledgeBaseDocument.findUnique({
      where: { id },
      include: { chunks: { orderBy: { chunkIndex: 'asc' } } },
    });
  }

  async listDocuments(filters: {
    search?: string;
    type?: string;
    category?: string;
    status?: string;
    tag?: string;
    skip?: number;
    take?: number;
  }) {
    const where: any = {};
    if (filters.type) where.type = filters.type;
    if (filters.category) where.category = filters.category;
    if (filters.status) where.status = filters.status;
    if (filters.tag) where.tags = { has: filters.tag };
    if (filters.search) {
      where.OR = [
        { title: { contains: filters.search, mode: 'insensitive' } },
        { content: { contains: filters.search, mode: 'insensitive' } },
      ];
    }

    const [items, total] = await Promise.all([
      prisma.knowledgeBaseDocument.findMany({
        where,
        orderBy: { updatedAt: 'desc' },
        skip: filters.skip || 0,
        take: filters.take || 50,
      }),
      prisma.knowledgeBaseDocument.count({ where }),
    ]);

    return { items, total };
  }

  private async indexDocument(document: any, chunkSize: number, chunkOverlap: number) {
    await prisma.knowledgeBaseChunk.deleteMany({ where: { documentId: document.id } });

    const chunks = this.chunkText(document.content, chunkSize, chunkOverlap);
    if (chunks.length === 0) {
      await prisma.knowledgeBaseDocument.update({
        where: { id: document.id },
        data: { lastIndexedAt: new Date() },
      });
      return;
    }

    // 尝试生成向量；失败则仅保留文本，走全文/相似度检索
    let embeddings: (number[] | null)[] = await this.tryGenerateEmbeddings(chunks);

    for (let i = 0; i < chunks.length; i++) {
      const embedding = embeddings[i] ? this.vectorToString(embeddings[i]!) : null;
      if (embedding) {
        await prisma.$executeRawUnsafe(
          `INSERT INTO knowledge_base_chunks (id, document_id, content, embedding, chunk_index, metadata, created_at, updated_at) VALUES (gen_random_uuid(), $1, $2, $3::vector, $4, $5::jsonb, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
          document.id,
          chunks[i],
          embedding,
          i,
          JSON.stringify({ sourceType: document.type })
        );
      } else {
        await prisma.$executeRawUnsafe(
          `INSERT INTO knowledge_base_chunks (id, document_id, content, embedding, chunk_index, metadata, created_at, updated_at) VALUES (gen_random_uuid(), $1, $2, NULL, $3, $4::jsonb, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
          document.id,
          chunks[i],
          i,
          JSON.stringify({ sourceType: document.type })
        );
      }
    }

    await prisma.knowledgeBaseDocument.update({
      where: { id: document.id },
      data: { lastIndexedAt: new Date() },
    });
  }

  private async tryGenerateEmbeddings(chunks: string[]): Promise<(number[] | null)[]> {
    if (this.embeddingAvailable === false) {
      return chunks.map(() => null);
    }
    try {
      const embeddings = await Promise.all(chunks.map((chunk) => this.aiService.createEmbedding(chunk)));
      this.embeddingAvailable = true;
      return embeddings;
    } catch (error: any) {
      // 如果 embedding API 不可用，后续跳过
      this.embeddingAvailable = false;
      return chunks.map(() => null);
    }
  }

  async reindexDocument(id: string) {
    this.embeddingAvailable = null;
    const doc = await prisma.knowledgeBaseDocument.findUnique({ where: { id } });
    if (!doc) throw new Error('Document not found');
    await this.indexDocument(doc, doc.chunkSize, doc.chunkOverlap);
    return doc;
  }

  private async normalizeQuery(query: string): Promise<string> {
    // 如果已经是中文，直接搜索
    if (/[\u4e00-\u9fa5]/.test(query)) return query;
    try {
      const { content } = await this.aiService.chat([
        { role: 'system', content: 'Translate the user query into Chinese for searching a Chinese knowledge base. Output only the translated query, no extra text.' },
        { role: 'user', content: query },
      ]);
      return content?.trim() || query;
    } catch (error) {
      return query;
    }
  }

  async search(options: SearchOptions): Promise<SearchResult[]> {
    const { query: rawQuery, type, category, status = 'active', limit = 5, minScore = 0.1 } = options;
    const query = await this.normalizeQuery(rawQuery);

    // 优先尝试向量检索
    if (this.embeddingAvailable !== false) {
      try {
        const vectorResults = await this.vectorSearch(query, type, category, status, limit, minScore);
        if (vectorResults.length > 0) return vectorResults;
      } catch (error: any) {
        this.embeddingAvailable = false;
        // 向量不可用则继续走全文检索
      }
    }

    return this.fullTextSearch(query, type, category, status, limit, minScore);
  }

  private async vectorSearch(
    query: string,
    type?: string,
    category?: string,
    status = 'active',
    limit = 5,
    minScore = 0.5
  ): Promise<SearchResult[]> {
    if (this.embeddingAvailable === false) throw new Error('Embedding API not available');

    const queryEmbedding = await this.aiService.createEmbedding(query);
    const vector = this.vectorToString(queryEmbedding);

    const params: any[] = [vector, limit * 2, status];
    let idx = 4;
    const conditions: string[] = [`d.status = $${idx - 1}`];
    if (type) {
      conditions.push(`d.type = $${idx++}`);
      params.push(type);
    }
    if (category) {
      conditions.push(`d.category = $${idx++}`);
      params.push(category);
    }

    const whereClause = `WHERE ${conditions.join(' AND ')}`;

    const results: any[] = await prisma.$queryRawUnsafe(
      `SELECT c.id AS chunk_id, c.content, c.chunk_index,
              d.id AS document_id, d.title, d.type, d.category, d.tags, d.source_url,
              1 - (c.embedding <=> $1::vector) AS score
       FROM knowledge_base_chunks c
       JOIN knowledge_base_documents d ON c.document_id = d.id
       ${whereClause}
       ORDER BY c.embedding <=> $1::vector
       LIMIT $2`,
      ...params
    );

    return results
      .filter((r: any) => parseFloat(r.score) >= minScore)
      .slice(0, limit)
      .map((r: any) => ({
        chunkId: r.chunk_id,
        content: r.content,
        chunkIndex: r.chunk_index,
        score: parseFloat(r.score),
        document: {
          id: r.document_id,
          title: r.title,
          type: r.type,
          category: r.category,
          tags: r.tags || [],
          sourceUrl: r.source_url,
        },
      }));
  }

  private tokenize(query: string): string[] {
    const cleaned = query.replace(/[\p{P}\p{S}]+/gu, ' ').trim();
    if (!cleaned) return [];
    const tokens = cleaned.split(/\s+/).filter((t) => t.length > 0);
    const terms: string[] = [];
    const cjkRegex = /[\u4e00-\u9fa5]/;

    for (const token of tokens) {
      if (cjkRegex.test(token) && token.length >= 2) {
        for (let i = 0; i < token.length - 1; i++) {
          terms.push(token.slice(i, i + 2));
        }
      } else if (token.length > 0) {
        terms.push(token);
      }
    }

    return [...new Set(terms)];
  }

  private async fullTextSearch(
    query: string,
    type?: string,
    category?: string,
    status = 'active',
    limit = 5,
    minScore = 0.1
  ): Promise<SearchResult[]> {
    const terms = this.tokenize(query);
    if (terms.length === 0) return [];

    const params: any[] = [status, limit * 2];
    let idx = 3;
    const conditions: string[] = [`d.status = $1`];
    if (type) {
      conditions.push(`d.type = $${idx++}`);
      params.push(type);
    }
    if (category) {
      conditions.push(`d.category = $${idx++}`);
      params.push(category);
    }

    const likeClauses: string[] = [];
    const scoreParts: string[] = [];
    for (const term of terms) {
      likeClauses.push(`c.content ILIKE $${idx}`);
      scoreParts.push(`(CASE WHEN c.content ILIKE $${idx} THEN 1 ELSE 0 END)`);
      params.push(`%${term}%`);
      idx++;
    }

    const whereClause = `WHERE ${conditions.join(' AND ')} AND (${likeClauses.join(' OR ')})`;

    const results: any[] = await prisma.$queryRawUnsafe(
      `SELECT c.id AS chunk_id, c.content, c.chunk_index,
              d.id AS document_id, d.title, d.type, d.category, d.tags, d.source_url,
              (${scoreParts.join(' + ')})::float / ${terms.length} AS score
       FROM knowledge_base_chunks c
       JOIN knowledge_base_documents d ON c.document_id = d.id
       ${whereClause}
       ORDER BY score DESC
       LIMIT $2`,
      ...params
    );

    return results
      .filter((r: any) => parseFloat(r.score) >= minScore)
      .slice(0, limit)
      .map((r: any) => ({
        chunkId: r.chunk_id,
        content: r.content,
        chunkIndex: r.chunk_index,
        score: parseFloat(r.score),
        document: {
          id: r.document_id,
          title: r.title,
          type: r.type,
          category: r.category,
          tags: r.tags || [],
          sourceUrl: r.source_url,
        },
      }));
  }

  async searchContext(query: string, limit = 5): Promise<string> {
    const results = await this.search({ query, limit, minScore: 0.05 });
    if (results.length === 0) return '';

    return results
      .map((r, i) => `[知识 ${i + 1}] ${r.document.title}${r.document.category ? ` (${r.document.category})` : ''}\n${r.content}`)
      .join('\n\n---\n\n');
  }

  async ask(query: string): Promise<{ answer: string; sources: SearchResult[] }> {
    const sources = await this.search({ query, limit: 5, minScore: 0.05 });
    const context = sources.length
      ? sources.map((r, i) => `[${i + 1}] ${r.document.title}: ${r.content}`).join('\n\n')
      : '无相关背景资料。';

    const chat = new AIService('chat');
    const { content } = await chat.chat([
      {
        role: 'system',
        content: `You are a helpful assistant. Use ONLY the provided knowledge context to answer the user's question in the same language as the question. If the context does not contain the answer, say so and do not make up facts. Cite the source numbers when possible.`,
      },
      {
        role: 'user',
        content: `Context:\n${context}\n\nQuestion: ${query}`,
      },
    ]);

    return { answer: content, sources };
  }
}
