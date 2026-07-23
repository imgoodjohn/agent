import { Router } from 'express';
import multer from 'multer';
import aiController from '../controllers/ai.controller';
import { authenticate } from '../middlewares/auth.middleware';

const router = Router();

// 配置 multer 用于语音文件上传
const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 10 * 1024 * 1024, // 10MB
  },
  fileFilter: (req, file, cb) => {
    const allowedMimes = ['audio/ogg', 'audio/mpeg', 'audio/wav', 'audio/webm', 'audio/mp4'];
    if (allowedMimes.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error('Invalid audio file type'));
    }
  },
});

// 所有 AI 端点需要认证
router.use(authenticate);

// 聊天消息（AI 回复生成）
router.post('/chat', aiController.chat);

// 语音消息 - 直接上传（AI 语音转文字）
router.post('/voice', upload.single('audio'), aiController.voiceMessage);

// 语音消息 - WhatsApp webhook（AI 语音转文字）
router.post('/whatsapp/voice', aiController.whatsappVoiceMessage);

export default router;
