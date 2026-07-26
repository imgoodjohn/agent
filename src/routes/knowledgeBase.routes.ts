import { Router } from 'express';
import multer from 'multer';
import { authenticate } from '../middleware/auth';
import { asyncHandler } from '../middleware/errorHandler';
import { KnowledgeBaseService } from '../services/knowledgeBase.service';

const router = Router();
const service = new KnowledgeBaseService();

const upload = multer({
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const allowed = ['text/plain', 'text/markdown', 'text/x-markdown', 'application/markdown', 'application/octet-stream'];
    const ext = file.originalname.split('.').pop()?.toLowerCase();
    if (allowed.includes(file.mimetype) || ext === 'txt' || ext === 'md' || ext === 'markdown') {
      cb(null, true);
    } else {
      cb(new Error('Only .txt and .md files are supported'));
    }
  },
});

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

// 文件上传导入
router.post(
  '/import/file',
  upload.single('file'),
  asyncHandler(async (req, res) => {
    if (!req.file) {
      return res.status(400).json({ message: 'file is required' });
    }

    const { type = 'knowledge', category, tags, sourceUrl, chunkSize, chunkOverlap } = req.body;
    const content = req.file.buffer.toString('utf-8');

    const tagList = tags ? tags.split(',').map((t: string) => t.trim()).filter(Boolean) : [];

    // 按二级标题拆分，没有则作为单篇文档
    const sections = content.split(/\n##\s+/).filter((s: string) => s.trim());
    const docs: any[] = [];

    if (sections.length <= 1) {
      const doc = await service.createDocument({
        title: req.file.originalname.replace(/\.[^.]+$/, '') || 'Imported file',
        content,
        type,
        category,
        tags: tagList,
        sourceUrl,
        chunkSize: chunkSize ? parseInt(chunkSize, 10) : undefined,
        chunkOverlap: chunkOverlap ? parseInt(chunkOverlap, 10) : undefined,
      });
      docs.push(doc);
    } else {
      const result = await service.importDocuments({
        content,
        type,
        category,
        tags: tagList,
        sourceUrl,
        chunkSize: chunkSize ? parseInt(chunkSize, 10) : undefined,
        chunkOverlap: chunkOverlap ? parseInt(chunkOverlap, 10) : undefined,
      });
      docs.push(...(result.documents || []));
    }

    return res.status(201).json({ count: docs.length, documents: docs });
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

export default router;
