import prisma from '../config/database';
import { AIService } from './ai/aiService';
import { logger } from '../utils/logger';

const LanguageDetect = require('languagedetect');
const langDetector = new LanguageDetect();

const LANG_NAME_MAP: Record<string, string> = {
  english: 'en',
  chinese: 'zh',
  portuguese: 'pt',
  spanish: 'es',
  french: 'fr',
  german: 'de',
  italian: 'it',
  dutch: 'nl',
  russian: 'ru',
  japanese: 'ja',
  korean: 'ko',
  arabic: 'ar',
  turkish: 'tr',
  polish: 'pl',
  swedish: 'sv',
  norwegian: 'no',
  danish: 'da',
  finnish: 'fi',
  hindi: 'hi',
  thai: 'th',
  vietnamese: 'vi',
  indonesian: 'id',
  malay: 'ms',
  greek: 'el',
  hebrew: 'he',
  albanian: 'sq',
  azeri: 'az',
  bengali: 'bn',
  bulgarian: 'bg',
  cebuano: 'ceb',
  croatian: 'hr',
  czech: 'cs',
  estonian: 'et',
  farsi: 'fa',
  hausa: 'ha',
  hawaiian: 'haw',
  hungarian: 'hu',
  icelandic: 'is',
  kazakh: 'kk',
  kyrgyz: 'ky',
  latin: 'la',
  latvian: 'lv',
  lithuanian: 'lt',
  macedonian: 'mk',
  mongolian: 'mn',
  nepali: 'ne',
  pashto: 'ps',
  pidgin: 'tpi',
  romanian: 'ro',
  serbian: 'sr',
  slovak: 'sk',
  slovene: 'sl',
  somali: 'so',
  swahili: 'sw',
  tagalog: 'tl',
  ukrainian: 'uk',
  urdu: 'ur',
  uzbek: 'uz',
  welsh: 'cy',
};

function heuristicLanguage(text: string): string | null {
  if (!text || text.length < 2) return null;
  const sample = text.slice(0, 500);
  const chars = sample.replace(/\s/g, '');
  if (!chars) return null;
  let zh = 0, ja = 0, ko = 0, latin = 0, hebrew = 0, thai = 0, greek = 0, bengali = 0;
  for (const ch of chars) {
    if (/[\u4e00-\u9fa5]/.test(ch)) zh++;
    else if (/[\u3040-\u30ff]/.test(ch)) ja++;
    else if (/[\uac00-\ud7af]/.test(ch)) ko++;
    else if (/[\u0590-\u05ff]/.test(ch)) hebrew++;
    else if (/[\u0e00-\u0e7f]/.test(ch)) thai++;
    else if (/[\u0370-\u03ff]/.test(ch)) greek++;
    else if (/[\u0980-\u09ff]/.test(ch)) bengali++;
    else if (/[A-Za-zÀ-ÿ]/.test(ch)) latin++;
  }
  const len = chars.length;
  if (zh / len > 0.3) return 'zh';
  if (ja / len > 0.3) return 'ja';
  if (ko / len > 0.3) return 'ko';
  if (hebrew / len > 0.3) return 'he';
  if (thai / len > 0.3) return 'th';
  if (greek / len > 0.3) return 'el';
  if (bengali / len > 0.3) return 'bn';
  if (latin / len > 0.5) return 'en';
  return null;
}

function latinScriptRefine(sample: string, candidate: string): string {
  // Distinctive letter/diacritic families for Latin-script languages
  if (/[łńżźćśąę]/.test(sample)) return 'pl';
  if (/[řěů]/.test(sample)) return 'cs';
  if (/[ôŕĺľ]/.test(sample) || /\bkoľko\b/i.test(sample)) return 'sk';
  if (/\bkolik\b/i.test(sample) && !/koľko/i.test(sample)) return 'cs';
  if (/\b(?:bok|hvala|zdravo)\b/i.test(sample) && /[šđčć]/.test(sample)) return 'hr';
  if (/[ʻ]/u.test(sample) || (/\b(?:aloha|mahalo|makemake|keiki|hānau|ʻāina)\b/i.test(sample) && /[āēīōū]/.test(sample))) return 'haw';
  if (/\bkainuoja\b/i.test(sample) || /\bkiek\b/i.test(sample)) return 'lt';
  if (/[āēīūļņģ]/.test(sample)) return 'lv';
  if (/[ąęėįų]/.test(sample)) return 'lt';
  if (/[őű]/.test(sample)) return 'hu';
  if (/[ăâîșț]/.test(sample)) return 'ro';
  if (/[ğış]/.test(sample)) return 'tr';
  if (/\b(?:olá|obrigado|muito|não|sim|tudo|cust)\b|\bcusta\b/i.test(sample)) return 'pt';
  if (/\b(?:questo|quella|grazie|ciao|molto|tutto|amore|buongiorno|buonasera)\b/i.test(sample)) return 'it';
  if (/[ñ¿¡]/.test(sample) || /\b(?:cuest|gracias|hola|más|señor|señora|usted|bien)\b/i.test(sample)) return 'es';
  if (/\b(?:hoeveel|deze|het|wat|waarom|bedankt|tot ziens)\b/i.test(sample)) return 'nl';
  if (/\b(?:faint|cynnyrch|hwn|mae|diolch)\b/i.test(sample) || /[ŵŷ]/.test(sample)) return 'cy';
  if ((candidate === 'ms' || candidate === 'id') && /\bhalo\b/i.test(sample)) return 'id';
  if ((candidate === 'ms' || candidate === 'id') && /\bhelo\b/i.test(sample)) return 'ms';
  return candidate;
}

function cyrillicScriptRefine(sample: string, candidate: string): string {
  // Kazakh before others because it shares і/ү/ө with Ukrainian/Mongolian
  if (/[әғқңһұ]/.test(sample)) return 'kk';
  if (/[өү]/.test(sample)) return 'mn';
  if (/[іїєґ]/.test(sample)) return 'uk';
  if (/[ыъэё]/.test(sample)) return 'ru';
  if (/[ѕѓќ]/.test(sample) || /колку/.test(sample)) return 'mk';
  if (/[љњђћ]/.test(sample) || /колико/.test(sample)) return 'sr';
  return candidate;
}

function detectTextLanguage(text: string): string {
  const heur = heuristicLanguage(text);
  if (heur && heur !== 'en') return heur;
  const sample = text.slice(0, 500).trim();
  if (sample.length < 5) return heur || 'en';
  let candidate = heur || 'en';
  try {
    const result = langDetector.detect(sample, 1)[0];
    if (result && result[1] > 0.05) {
      const name = result[0].toLowerCase();
      candidate = LANG_NAME_MAP[name] || candidate;
    }
  } catch (e) {}
  if (/[\u0400-\u04FF]/.test(sample)) candidate = cyrillicScriptRefine(sample, candidate);
  if (/[A-Za-zÀ-ÿ]/.test(sample)) candidate = latinScriptRefine(sample, candidate);
  return candidate;
}

export interface CreateDocumentInput {
  title: string;
  content: string;
  type?: string;
  category?: string;
  tags?: string[];
  sourceUrl?: string;
  status?: string;
  language?: string;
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
  queryLanguage?: string;
  targetLanguages?: string[];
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
    language?: string;
  };
}

interface SearchBucket {
  query: string;
  language: string;
  results: SearchResult[];
}

export class KnowledgeBaseService {
  private aiService = new AIService('embedding');
  private embeddingAvailable: boolean | null = null;

  // 保留 Markdown 结构，按段落滑窗分块；超小标题避免拆散
  chunkText(text: string, chunkSize = 1000, overlap = 200): string[] {
    const clean = text.replace(/\r\n/g, '\n').trim();
    if (!clean) return [];
    if (clean.length <= chunkSize) return [clean];

    const paragraphs = clean.split(/\n{2,}/).filter((p) => p.trim());
    const chunks: string[] = [];
    let current = '';

    for (const para of paragraphs) {
      // 单个段落超过 chunkSize 时按句子切分
      if (para.length > chunkSize) {
        if (current) {
          chunks.push(current.trim());
          current = '';
        }
        const sentences = para.match(/[^。？！.?!]+[。？！.?!]+|[^。？！.?!]+$/g) || [para];
        let sentenceBuffer = '';
        for (const sentence of sentences) {
          if (sentenceBuffer && sentenceBuffer.length + sentence.length + 1 > chunkSize) {
            chunks.push(sentenceBuffer.trim());
            sentenceBuffer = sentenceBuffer.slice(-overlap) + sentence;
          } else {
            sentenceBuffer = sentenceBuffer ? sentenceBuffer + sentence : sentence;
          }
        }
        if (sentenceBuffer) chunks.push(sentenceBuffer.trim());
        continue;
      }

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

  // 检测文档语言，采样标题+正文前 500 字符，本地检测失败再尝试 LLM
  async detectDocumentLanguage(title: string, content: string): Promise<string> {
    const sample = (title + '\n' + content).slice(0, 500);
    const detected = detectTextLanguage(sample);
    if (detected !== 'en') return detected;
    try {
      const ai = await this.aiService.detectLanguage(sample);
      return ai || detected;
    } catch (error: any) {
      logger.warn('Document language detection failed', { error: error.message, title });
      return detected;
    }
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
      language,
      chunkSize = 1000,
      chunkOverlap = 200,
    } = input;

    const documentLanguage = language && language !== 'auto' ? language : (await this.detectDocumentLanguage(title, content));

    const document = await prisma.knowledgeBaseDocument.create({
      data: {
        title,
        content,
        type,
        category,
        tags,
        sourceUrl,
        status,
        language: documentLanguage,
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
    if ((input.language === undefined || input.language === 'auto') && input.content !== undefined) {
      // 内容变了但语言未显式指定：自动重检
      data.language = await this.detectDocumentLanguage(data.title || existing.title, input.content);
    } else if (input.language === 'auto') {
      data.language = await this.detectDocumentLanguage(data.title || existing.title, existing.content);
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
    language?: string;
    skip?: number;
    take?: number;
  }) {
    const where: any = {};
    if (filters.type) where.type = filters.type;
    if (filters.category) where.category = filters.category;
    if (filters.status) where.status = filters.status;
    if (filters.language) where.language = filters.language;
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

  async getUniqueValues() {
    const [typeRows, categoryRows, tagRows] = await Promise.all([
      prisma.knowledgeBaseDocument.findMany({ distinct: ['type'], select: { type: true } }),
      prisma.knowledgeBaseDocument.findMany({ distinct: ['category'], select: { category: true }, where: { category: { not: null } } }),
      prisma.$queryRawUnsafe<{ tag: string }[]>(`SELECT DISTINCT unnest(tags) AS tag FROM knowledge_base_documents WHERE array_length(tags, 1) > 0`),
    ]);
    return {
      types: [...new Set(typeRows.map((r: any) => r.type).filter(Boolean))],
      categories: [...new Set(categoryRows.map((r: any) => r.category).filter(Boolean))],
      tags: [...new Set(tagRows.map((r: any) => r.tag).filter(Boolean))],
    };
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

    const embeddings = await this.tryGenerateEmbeddings(chunks);

    for (let i = 0; i < chunks.length; i++) {
      const embedding = embeddings[i] ? this.vectorToString(embeddings[i]!) : null;
      const metadata = JSON.stringify({
        sourceType: document.type,
        language: document.language,
      });
      if (embedding) {
        await prisma.$executeRawUnsafe(
          `INSERT INTO knowledge_base_chunks (id, document_id, content, embedding, chunk_index, metadata, created_at, updated_at) VALUES (gen_random_uuid(), $1, $2, $3::vector, $4, $5::jsonb, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
          document.id,
          chunks[i],
          embedding,
          i,
          metadata
        );
      } else {
        await prisma.$executeRawUnsafe(
          `INSERT INTO knowledge_base_chunks (id, document_id, content, embedding, chunk_index, metadata, created_at, updated_at) VALUES (gen_random_uuid(), $1, $2, NULL, $3, $4::jsonb, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
          document.id,
          chunks[i],
          i,
          metadata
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

  private async detectQueryLanguage(query: string): Promise<string> {
    // 优先用 LLM 检测，最准确；失败时回退到本地启发式
    try {
      const ai = await this.aiService.detectLanguage(query);
      if (ai) return ai;
    } catch (error: any) {
      logger.warn('Query language detection failed', { error: error.message, query });
    }
    return detectTextLanguage(query);
  }

  // 获取当前知识库中所有文档语言
  private async getDocumentLanguages(filters: { type?: string; category?: string; status?: string; includeArchived?: boolean }): Promise<string[]> {
    const status = filters.includeArchived ? undefined : (filters.status || 'active');
    const where: any = {};
    if (filters.type) where.type = filters.type;
    if (filters.category) where.category = filters.category;
    if (status) where.status = status;

    const ALLOWED_FILTER_FIELDS = new Set(['type', 'category', 'status']);
    const safeWhere = Object.fromEntries(Object.entries(where).filter(([k]) => ALLOWED_FILTER_FIELDS.has(k)));
    const rows: any[] = await prisma.$queryRawUnsafe(
      `SELECT DISTINCT language FROM knowledge_base_documents ${Object.keys(safeWhere).length > 0 ? 'WHERE ' + Object.keys(safeWhere).map((k, i) => `"${k}" = $${i + 1}`).join(' AND ') : ''}`,
      ...Object.values(safeWhere)
    );
    return rows.map((r: any) => r.language).filter(Boolean);
  }

  async search(options: SearchOptions): Promise<SearchResult[]> {
    const { query: rawQuery, type, category, status = 'active', limit = 5, minScore = 0.05, queryLanguage, targetLanguages, includeArchived } = options;

    // 1. 检测查询语言
    const detectedLanguage = queryLanguage || (await this.detectQueryLanguage(rawQuery));

    // 2. 获取目标文档语言集合
    const docLanguages = targetLanguages && targetLanguages.length > 0
      ? targetLanguages
      : await this.getDocumentLanguages({ type, category, status, includeArchived });

    // 如果知识库为空，直接返回
    if (docLanguages.length === 0) return [];

    // 3. 向量检索和查询原语言全文检索并行
    let vectorResults: SearchResult[] = [];
    let detectedLangResults: SearchResult[] = [];

    const searchPromises: Promise<void>[] = [];

    if (this.embeddingAvailable !== false) {
      searchPromises.push(
        this.vectorSearch(rawQuery, type, category, status, limit * 3, minScore, includeArchived)
          .then((r) => { vectorResults = r; })
          .catch(() => { this.embeddingAvailable = false; })
      );
    }

    if (docLanguages.includes(detectedLanguage)) {
      searchPromises.push(
        this.fullTextSearch(rawQuery, type, category, status, limit * 3, minScore, detectedLanguage, includeArchived)
          .then((r) => { detectedLangResults = r; })
          .catch((error: any) => {
            logger.warn(`Full-text search failed for language ${detectedLanguage}`, { error: error.message });
          })
      );
    }

    await Promise.all(searchPromises);

    const searchBuckets: SearchBucket[] = [];
    if (detectedLangResults.length > 0) {
      searchBuckets.push({ query: rawQuery, language: detectedLanguage, results: detectedLangResults });
    }

    // 4. 向量 + 原语言召回不足时，批量翻译并并行召回其他语言
    const needCrossLingual = vectorResults.length + detectedLangResults.length < limit;
    if (needCrossLingual) {
      const fallbackLanguages = docLanguages.filter((lang) => lang && lang !== detectedLanguage);
      const translatedQueries = await Promise.all(
        fallbackLanguages.map(async (lang) => {
          try {
            const query = await this.translateQuery(rawQuery, lang);
            return { lang, query };
          } catch (error: any) {
            logger.warn(`Query translation failed for language ${lang}`, { error: error.message });
            return { lang, query: null as string | null };
          }
        })
      );
      const crossSearchPromises = translatedQueries
        .filter((item): item is { lang: string; query: string } => !!item.query)
        .map(async (item) => {
          try {
            const results = await this.fullTextSearch(item.query, type, category, status, limit * 3, minScore, item.lang, includeArchived);
            return results.length > 0 ? { query: item.query, language: item.lang, results } : null;
          } catch (error: any) {
            logger.warn(`Full-text search failed for language ${item.lang}`, { error: error.message });
            return null;
          }
        });
      const crossResults = await Promise.all(crossSearchPromises);
      for (const bucket of crossResults) {
        if (bucket) searchBuckets.push(bucket);
      }
    }

    // 5. RRF 合并向量 + 多语言全文结果
    const merged = this.mergeWithRRF([{ query: rawQuery, language: detectedLanguage, results: vectorResults }, ...searchBuckets], limit * 2);

    // 6. 轻量重排序：短语/标题命中加分，提升 MRR
    const reranked = this.rerankResults(rawQuery, merged, limit);

    return reranked.filter((r) => r.score >= minScore).slice(0, limit);
  }

  // Reciprocal Rank Fusion：对不同检索源/不同语言的结果做排名融合；保留最高原始 score 用于展示
  private mergeWithRRF(buckets: SearchBucket[], limit: number, k = 60): SearchResult[] {
    const scoreMap = new Map<string, { result: SearchResult; rrf: number }>();

    for (const bucket of buckets) {
      bucket.results.forEach((result, rank) => {
        const id = result.chunkId;
        const rrfScore = 1 / (k + rank + 1);
        const existing = scoreMap.get(id);
        if (existing) {
          existing.rrf += rrfScore;
          if (result.score > existing.result.score) existing.result.score = result.score;
        } else {
          scoreMap.set(id, { result: { ...result }, rrf: rrfScore });
        }
      });
    }

    return Array.from(scoreMap.values())
      .sort((a, b) => b.rrf - a.rrf)
      .map((item) => item.result)
      .slice(0, limit);
  }

  // 把查询翻译为目标语言，用于跨语言全文召回；失败时返回原查询
  private async translateQuery(query: string, targetLanguage: string): Promise<string> {
    if (targetLanguage === 'zh' && /[\u4e00-\u9fa5]/.test(query)) return query;
    if (targetLanguage === 'en' && /^[A-Za-z\s\p{P}]+$/u.test(query)) return query;
    try {
      const { translatedText } = await this.aiService.translateText(query, targetLanguage);
      return translatedText || query;
    } catch (error: any) {
      logger.warn('Query translation failed', { error: error.message, query, targetLanguage });
      return query;
    }
  }

  // 轻量重排序：对 RRF 候选结果按关键词/短语匹配度加分
  private rerankResults(query: string, results: SearchResult[], limit: number): SearchResult[] {
    const terms = this.tokenize(query);
    const queryLower = query.toLowerCase();
    const scored = results.map((r) => {
      const text = `${r.document.title || ''} ${r.content}`.toLowerCase();
      let bonus = 0;

      for (const term of terms) {
        if (r.document.title?.toLowerCase().includes(term)) bonus += 0.35;
        else if (text.includes(term)) bonus += 0.08;
      }

      // 整句/整段完全命中额外加分
      if (r.document.title?.toLowerCase().includes(queryLower)) bonus += 0.8;
      if (r.content.toLowerCase().includes(queryLower)) bonus += 0.4;

      return { ...r, score: r.score + bonus };
    });

    return scored
      .sort((a, b) => b.score - a.score)
      .slice(0, limit);
  }

  private async vectorSearch(
    query: string,
    type?: string,
    category?: string,
    status = 'active',
    limit = 10,
    minScore = 0.5,
    includeArchived = false
  ): Promise<SearchResult[]> {
    if (this.embeddingAvailable === false) throw new Error('Embedding API not available');

    const queryEmbedding = await this.aiService.createEmbedding(query);
    const vector = this.vectorToString(queryEmbedding);

    const params: any[] = [vector, limit, status];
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
    if (!includeArchived) {
      conditions.push(`d.status <> 'archived'`);
    }

    const whereClause = `WHERE ${conditions.join(' AND ')}`;

    const results: any[] = await prisma.$queryRawUnsafe(
      `SELECT c.id AS chunk_id, c.content, c.chunk_index,
              d.id AS document_id, d.title, d.type, d.category, d.tags, d.source_url, d.language,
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
          language: r.language,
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
    limit = 10,
    minScore = 0.1,
    language?: string,
    includeArchived = false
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
    if (language) {
      conditions.push(`d.language = $${idx++}`);
      params.push(language);
    }
    if (!includeArchived) {
      conditions.push(`d.status <> 'archived'`);
    }

    const likeClauses: string[] = [];
    const scoreParts: string[] = [];
    for (const term of terms) {
      const lowerTerm = term.toLowerCase();
      // chunk 命中
      likeClauses.push(`LOWER(c.content) LIKE $${idx}`);
      scoreParts.push(`(CASE WHEN LOWER(c.content) LIKE $${idx} THEN 1 ELSE 0 END)`);
      params.push(`%${lowerTerm}%`);
      idx++;
    }

    // 文档级命中加权更高，用于提升标题/正文的召回
    for (const term of terms) {
      const lowerTerm = term.toLowerCase();
      likeClauses.push(`LOWER(d.title) LIKE $${idx}`);
      scoreParts.push(`(CASE WHEN LOWER(d.title) LIKE $${idx} THEN 4 ELSE 0 END)`);
      params.push(`%${lowerTerm}%`);
      idx++;

      likeClauses.push(`LOWER(d.content) LIKE $${idx}`);
      scoreParts.push(`(CASE WHEN LOWER(d.content) LIKE $${idx} THEN 1 ELSE 0 END)`);
      params.push(`%${lowerTerm}%`);
      idx++;
    }

    const whereClause = `WHERE ${conditions.join(' AND ')} AND (${likeClauses.join(' OR ')})`;

    const results: any[] = await prisma.$queryRawUnsafe(
      `SELECT c.id AS chunk_id, c.content, c.chunk_index,
              d.id AS document_id, d.title, d.type, d.category, d.tags, d.source_url, d.language,
              (${scoreParts.join(' + ')})::float / ${terms.length * 2} AS score
       FROM knowledge_base_chunks c
       JOIN knowledge_base_documents d ON c.document_id = d.id
       ${whereClause}
       ORDER BY score DESC
       LIMIT $2`,
      ...params
    );

    return results
      .filter((r: any) => parseFloat(r.score) >= minScore)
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
          language: r.language,
        },
      }));
  }

  async searchContext(query: string, limit = 5, queryLanguage?: string): Promise<string> {
    const results = await this.search({ query, limit, minScore: 0.05, queryLanguage });
    if (results.length === 0) return '';

    return results
      .map((r, i) => `[知识 ${i + 1}] ${r.document.title}${r.document.category ? ` (${r.document.category})` : ''}${r.document.language ? ` [${r.document.language}]` : ''}\n${r.content}`)
      .join('\n\n---\n\n');
  }

  async ask(query: string, queryLanguage?: string): Promise<{ answer: string; sources: SearchResult[] }> {
    const sources = await this.search({ query, limit: 5, minScore: 0.05, queryLanguage });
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

  // 批量导入：按二级标题拆分，每段检测语言
  async importDocuments(input: {
    content: string;
    title?: string;
    type?: string;
    category?: string;
    tags?: string[];
    sourceUrl?: string;
    language?: string;
    status?: string;
    chunkSize?: number;
    chunkOverlap?: number;
  }) {
    const { content, title: baseTitle, type = 'knowledge', category, tags = [], sourceUrl, language, status, chunkSize, chunkOverlap } = input;
    const sections = content.split(/\n##\s+/).filter((s) => s.trim());
    const docs: any[] = [];

    for (let i = 0; i < sections.length; i++) {
      const section = sections[i];
      const lines = section.split('\n');
      const sectionTitle = lines[0].replace(/^#+\s*/, '').trim() || 'Imported section';
      const title = sections.length === 1 && baseTitle ? baseTitle : (baseTitle ? `${baseTitle} - ${sectionTitle}` : sectionTitle);
      const body = lines.slice(1).join('\n').trim() || title;
      const docLanguage = language || (await this.detectDocumentLanguage(title, body));
      const doc = await this.createDocument({
        title,
        content: body,
        type,
        category,
        tags,
        sourceUrl,
        language: docLanguage,
        status,
        chunkSize,
        chunkOverlap,
      });
      docs.push(doc);
    }

    return { count: docs.length, documents: docs };
  }
}

// 确保知识库检索索引存在（幂等）
export async function ensureKnowledgeBaseIndexes() {
  try {
    await prisma.$executeRawUnsafe(`CREATE EXTENSION IF NOT EXISTS pg_trgm`);
    // 先删除旧索引，确保低版本表达式索引能正确重建
    await prisma.$executeRawUnsafe(`DROP INDEX IF EXISTS idx_kb_chunk_content_trgm`);
    await prisma.$executeRawUnsafe(`DROP INDEX IF EXISTS idx_kb_document_title_trgm`);
    await prisma.$executeRawUnsafe(`CREATE INDEX idx_kb_chunk_content_trgm ON knowledge_base_chunks USING gin (lower(content) gin_trgm_ops)`);
    await prisma.$executeRawUnsafe(`CREATE INDEX idx_kb_document_title_trgm ON knowledge_base_documents USING gin (lower(title) gin_trgm_ops)`);
  } catch (error: any) {
    logger.warn('Failed to create trigram indexes', { error: error.message });
  }

  try {
    await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS idx_kb_chunk_embedding_hnsw ON knowledge_base_chunks USING hnsw (embedding vector_l2_ops) WITH (m = 16, ef_construction = 64)`);
  } catch (error: any) {
    logger.warn('Failed to create HNSW vector index', { error: error.message });
  }
}
