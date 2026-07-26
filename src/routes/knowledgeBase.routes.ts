import { Router } from 'express';
import multer from 'multer';
import { authenticate } from '../middleware/auth';
import { asyncHandler } from '../middleware/errorHandler';
import { KnowledgeBaseService } from '../services/knowledgeBase.service';
import { KnowledgeBaseEvaluationService } from '../services/knowledgeBaseEvaluation.service';
import { logger } from '../utils/logger';

const router = Router();
const service = new KnowledgeBaseService();
const evalService = new KnowledgeBaseEvaluationService();

const upload = multer({
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const allowed = [
      'text/plain',
      'text/markdown',
      'text/x-markdown',
      'application/markdown',
      'text/csv',
      'application/pdf',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/msword',
      'application/octet-stream',
    ];
    const ext = file.originalname.split('.').pop()?.toLowerCase();
    const allowedExts = ['txt', 'md', 'markdown', 'csv', 'pdf', 'docx', 'doc'];
    if (allowed.includes(file.mimetype) || allowedExts.includes(ext || '')) {
      cb(null, true);
    } else {
      cb(new Error('Only .txt, .md, .csv, .pdf and .docx files are supported'));
    }
  },
});

function getFileExt(fileName: string): string {
  return (fileName.split('.').pop() || '').toLowerCase();
}

async function parsePdfBuffer(buffer: Buffer): Promise<string> {
  const pdf = require('pdf-parse');
  const { PDFParse } = pdf;
  const parser = new PDFParse({ data: buffer });
  try {
    const result = await parser.getText();
    await parser.destroy();
    return result?.text || '';
  } catch (error: any) {
    await parser.destroy();
    throw error;
  }
}

async function parseDocxBuffer(buffer: Buffer): Promise<string> {
  const mammoth = require('mammoth');
  const result = await mammoth.extractRawText({ buffer });
  return result.value || '';
}

function normalizeCsvHeader(header: string): string {
  return header
    .toLowerCase()
    .replace(/\s+/g, '_')
    .replace(/[^a-z0-9_]/g, '');
}

interface CsvDocumentInput {
  title?: string;
  content?: string;
  type?: string;
  category?: string;
  tags?: string;
  language?: string;
  status?: string;
  sourceUrl?: string;
  source_url?: string;
  chunkSize?: string;
  chunk_size?: string;
  chunkOverlap?: string;
  chunk_overlap?: string;
  [key: string]: string | undefined;
}

function getCsvField(record: CsvDocumentInput, names: string[]): string | undefined {
  for (const name of names) {
    const normalized = normalizeCsvHeader(name);
    for (const [key, value] of Object.entries(record)) {
      if (normalizeCsvHeader(key) === normalized && value !== undefined && value !== '') {
        return value;
      }
    }
  }
  return undefined;
}

async function parseCsvBuffer(buffer: Buffer, baseFileName: string): Promise<Array<{ title: string; content: string; metadata: any }>> {
  const { parse } = require('csv-parse/sync');
  const text = buffer.toString('utf-8');
  let rows: any[];
  try {
    rows = parse(text, { columns: true, skip_empty_lines: true, trim: true, bom: true });
  } catch (error: any) {
    logger.warn('CSV header parse failed, fallback to array rows', { error: error.message });
    rows = parse(text, { skip_empty_lines: true, trim: true });
  }

  const docs: Array<{ title: string; content: string; metadata: any }> = [];
  const titleNames = ['title', '标题', 'name', '名称', 'subject'];
  const contentNames = ['content', '正文', 'text', '内容', 'body', 'description'];
  const typeNames = ['type', '类型', 'kind'];
  const categoryNames = ['category', '分类'];
  const tagsNames = ['tags', '标签', 'tag'];
  const languageNames = ['language', '语言', 'lang'];
  const statusNames = ['status', '状态'];
  const sourceUrlNames = ['source_url', 'sourceurl', 'source_url', '来源链接', 'url'];
  const chunkSizeNames = ['chunk_size', 'chunksize', '分块大小'];
  const chunkOverlapNames = ['chunk_overlap', 'chunkoverlap', '重叠大小'];

  rows.forEach((row: any, index: number) => {
    let title = getCsvField(row, titleNames);
    let content = getCsvField(row, contentNames);
    let type = getCsvField(row, typeNames);
    let category = getCsvField(row, categoryNames);
    let tags = getCsvField(row, tagsNames);
    let language = getCsvField(row, languageNames);
    let status = getCsvField(row, statusNames);
    let sourceUrl = getCsvField(row, sourceUrlNames);
    let chunkSize = getCsvField(row, chunkSizeNames);
    let chunkOverlap = getCsvField(row, chunkOverlapNames);

    if (!title || !content) {
      const values = Object.values(row).map((v) => String(v || '').trim()).filter(Boolean);
      if (values.length >= 2) {
        if (!title) title = values[0];
        if (!content) content = values.slice(1).join('\n');
      } else if (values.length === 1) {
        if (!content) content = values[0];
      } else {
        return;
      }
    }
    if (!title) title = `${baseFileName} 第 ${index + 1} 条`;

    docs.push({
      title,
      content: content || '',
      metadata: {
        type: type || 'knowledge',
        category,
        tags: tags ? tags.split(/[,，;]/).map((t: string) => t.trim()).filter(Boolean) : [],
        language,
        status,
        sourceUrl,
        chunkSize: chunkSize ? parseInt(chunkSize, 10) : undefined,
        chunkOverlap: chunkOverlap ? parseInt(chunkOverlap, 10) : undefined,
      },
    });
  });

  return docs;
}

async function extractFileDocuments(file: Express.Multer.File): Promise<Array<{ title: string; content: string; metadata: any }>> {
  const ext = getFileExt(file.originalname);
  const baseTitle = file.originalname.replace(/\.[^.]+$/, '');

  if (ext === 'csv') {
    return parseCsvBuffer(file.buffer, baseTitle);
  }

  let content = '';
  if (ext === 'pdf') {
    content = await parsePdfBuffer(file.buffer);
  } else if (ext === 'docx' || ext === 'doc') {
    content = await parseDocxBuffer(file.buffer);
  } else if (['txt', 'md', 'markdown'].includes(ext)) {
    content = file.buffer.toString('utf-8');
  } else {
    content = file.buffer.toString('utf-8');
  }

  if (!content.trim()) {
    return [];
  }

  return [{ title: baseTitle, content, metadata: {} }];
}

router.use(authenticate);

// 获取文档列表（支持搜索、筛选、分页）
router.get(
  '/documents',
  asyncHandler(async (req, res) => {
    const { search, type, category, status, language, tag, skip, take } = req.query;
    const result = await service.listDocuments({
      search: search as string | undefined,
      type: type as string | undefined,
      category: category as string | undefined,
      status: status as string | undefined,
      language: language as string | undefined,
      tag: tag as string | undefined,
      skip: skip ? parseInt(skip as string, 10) : undefined,
      take: take ? parseInt(take as string, 10) : undefined,
    });
    return res.json(result);
  })
);

// 获取单个文档及其 chunks
router.get(
  '/documents/:id',
  asyncHandler(async (req, res) => {
    const doc = await service.getDocument(req.params.id);
    if (!doc) return res.status(404).json({ message: 'Document not found' });
    return res.json(doc);
  })
);

// 创建文档并自动分块索引
router.post(
  '/documents',
  asyncHandler(async (req, res) => {
    const { title, content, type, category, tags, sourceUrl, status, language, chunkSize, chunkOverlap } = req.body;
    const doc = await service.createDocument({
      title,
      content,
      type,
      category,
      tags,
      sourceUrl,
      status,
      language,
      chunkSize,
      chunkOverlap,
    });
    return res.status(201).json(doc);
  })
);

// 更新文档并重新分块索引
router.put(
  '/documents/:id',
  asyncHandler(async (req, res) => {
    const doc = await service.updateDocument(req.params.id, req.body);
    return res.json(doc);
  })
);

// 删除文档
router.delete(
  '/documents/:id',
  asyncHandler(async (req, res) => {
    await service.deleteDocument(req.params.id);
    return res.json({ message: 'Document deleted' });
  })
);

// 重新索引文档
router.post(
  '/documents/:id/reindex',
  asyncHandler(async (req, res) => {
    const doc = await service.reindexDocument(req.params.id);
    return res.json(doc);
  })
);

// 批量粘贴导入：将文本按二级标题拆分为多个文档
router.post(
  '/import',
  asyncHandler(async (req, res) => {
    const { content, type = 'knowledge', category, tags, sourceUrl, chunkSize, chunkOverlap } = req.body;
    if (!content || typeof content !== 'string') {
      return res.status(400).json({ message: 'content is required' });
    }

    const result = await service.importDocuments({
      content,
      type,
      category,
      tags,
      sourceUrl,
      chunkSize,
      chunkOverlap,
    });

    return res.status(201).json(result);
  })
);

// 文件上传导入（支持 .txt .md .csv .pdf .docx .doc）
router.post(
  '/import/file',
  upload.single('file'),
  asyncHandler(async (req, res) => {
    if (!req.file) {
      return res.status(400).json({ message: 'file is required' });
    }

    const { type = 'knowledge', category, tags, sourceUrl, chunkSize, chunkOverlap } = req.body;
    const defaultTagList = tags ? tags.split(',').map((t: string) => t.trim()).filter(Boolean) : [];

    const extracted = await extractFileDocuments(req.file);
    if (!extracted || extracted.length === 0) {
      return res.status(400).json({ message: 'Could not extract any text from the file' });
    }

    const docs: any[] = [];
    for (const item of extracted) {
      const meta = item.metadata || {};
      const content = item.content;

      // CSV 内嵌元数据优先；UI 表单参数作为默认值
      if (item.metadata && Object.keys(item.metadata).length > 0) {
        const sections = content.split(/\n##\s+/).filter((s: string) => s.trim());
        if (sections.length <= 1) {
          const doc = await service.createDocument({
            title: item.title,
            content,
            type: meta.type || type,
            category: meta.category || category,
            tags: meta.tags?.length ? meta.tags : defaultTagList,
            sourceUrl: meta.sourceUrl || sourceUrl,
            language: meta.language,
            status: meta.status,
            chunkSize: meta.chunkSize ? parseInt(meta.chunkSize, 10) : chunkSize ? parseInt(chunkSize, 10) : undefined,
            chunkOverlap: meta.chunkOverlap ? parseInt(meta.chunkOverlap, 10) : chunkOverlap ? parseInt(chunkOverlap, 10) : undefined,
          });
          docs.push(doc);
        } else {
          const result = await service.importDocuments({
            content,
            title: item.title,
            type: meta.type || type,
            category: meta.category || category,
            tags: meta.tags?.length ? meta.tags : defaultTagList,
            sourceUrl: meta.sourceUrl || sourceUrl,
            language: meta.language,
            status: meta.status,
            chunkSize: meta.chunkSize ? parseInt(meta.chunkSize, 10) : chunkSize ? parseInt(chunkSize, 10) : undefined,
            chunkOverlap: meta.chunkOverlap ? parseInt(meta.chunkOverlap, 10) : chunkOverlap ? parseInt(chunkOverlap, 10) : undefined,
          });
          docs.push(...(result.documents || []));
        }
      } else {
        // PDF/Word/txt/md：整体作为一篇文档，再由服务按 chunk 切分
        const sections = content.split(/\n##\s+/).filter((s: string) => s.trim());
        if (sections.length <= 1) {
          const doc = await service.createDocument({
            title: item.title,
            content,
            type,
            category,
            tags: defaultTagList,
            sourceUrl,
            chunkSize: chunkSize ? parseInt(chunkSize, 10) : undefined,
            chunkOverlap: chunkOverlap ? parseInt(chunkOverlap, 10) : undefined,
          });
          docs.push(doc);
        } else {
          const result = await service.importDocuments({
            content,
            title: item.title,
            type,
            category,
            tags: defaultTagList,
            sourceUrl,
            chunkSize: chunkSize ? parseInt(chunkSize, 10) : undefined,
            chunkOverlap: chunkOverlap ? parseInt(chunkOverlap, 10) : undefined,
          });
          docs.push(...(result.documents || []));
        }
      }
    }

    return res.status(201).json({ count: docs.length, documents: docs });
  })
);

// 获取知识库中已有的类型、分类、标签去重列表（作为 base list）
router.get(
  '/meta/unique-values',
  asyncHandler(async (_req, res) => {
    const values = await service.getUniqueValues();
    return res.json(values);
  })
);

// 语义+全文混合搜索
router.post(
  '/search',
  asyncHandler(async (req, res) => {
    const { query, type, category, status, limit, minScore, queryLanguage } = req.body;
    if (!query) return res.status(400).json({ message: 'Query is required' });
    const results = await service.search({
      query,
      type,
      category,
      status,
      limit: limit ? parseInt(limit, 10) : 5,
      minScore: minScore !== undefined ? parseFloat(minScore) : 0.05,
      queryLanguage,
    });
    return res.json({ results });
  })
);

// 知识库问答
router.post(
  '/ask',
  asyncHandler(async (req, res) => {
    const { query, queryLanguage } = req.body;
    if (!query) return res.status(400).json({ message: 'Query is required' });
    const answer = await service.ask(query, queryLanguage);
    return res.json(answer);
  })
);

// 自动生成评测数据集
router.get(
  '/evaluate/queries',
  asyncHandler(async (_req, res) => {
    const queries = await evalService.autoGenerateQueries(10);
    return res.json({ queries });
  })
);

// 知识库性能评测
router.post(
  '/evaluate',
  asyncHandler(async (req, res) => {
    const { queries, k = [1, 3, 5, 10], mode = 'manual' } = req.body;
    let dataset = queries;
    if (mode === 'auto' || !dataset || dataset.length === 0) {
      dataset = await evalService.autoGenerateQueries(10);
    }
    if (!Array.isArray(dataset) || dataset.length === 0) {
      return res.status(400).json({ message: 'queries are required' });
    }
    const report = await evalService.evaluate(dataset, k);
    return res.json(report);
  })
);

export default router;
