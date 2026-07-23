import { Router } from 'express';
import { authenticate } from '../middleware/auth';
import prisma from '../config/database';
import { asyncHandler } from '../middleware/errorHandler';
import { t } from '../utils/i18n';
import { serializeDecimals } from '../utils/serialize';

const router = Router();

// 所有路由需要认证
router.use(authenticate);

// 获取配置
router.get(
  '/config',
  asyncHandler(async (_req, res) => {
    // 获取 AI 配置
    const aiConfig = await prisma.aiConfig.findFirst({
      where: { purpose: 'chat' },
    });

    // 获取集成配置
    const integrationConfig = await prisma.integrationConfig.findFirst();

    return res.json({
      aiConfig: aiConfig
        ? {
            openaiApiKey: aiConfig.openaiApiKey,
            openaiModel: aiConfig.openaiModel,
            customEndpoint: aiConfig.customEndpoint,
            confidenceThreshold: aiConfig.confidenceThreshold?.toNumber() || 0.7,
          }
        : null,
      integrationConfig: integrationConfig
        ? {
            whatsappAccessToken: integrationConfig.whatsappAccessToken,
            whatsappPhoneNumberId: integrationConfig.whatsappPhoneNumberId,
            whatsappVerifyToken: integrationConfig.whatsappVerifyToken,
            metaAppId: integrationConfig.metaAppId,
            metaAppSecret: integrationConfig.metaAppSecret,
          }
        : null,
    });
  })
);

// 更新 AI 配置
router.put(
  '/ai-config',
  asyncHandler(async (req, res) => {
    const { openaiApiKey, openaiModel, customEndpoint, confidenceThreshold } = req.body;

    if (!openaiApiKey || !openaiModel || confidenceThreshold === undefined) {
      return res.status(400).json({ message: t('errors.missing_required_fields') });
    }

    // 查找或创建 chat 配置
    let config = await prisma.aiConfig.findFirst({
      where: { purpose: 'chat' },
    });

    if (config) {
      config = await prisma.aiConfig.update({
        where: { id: config.id },
        data: {
          openaiApiKey,
          openaiModel,
          customEndpoint: customEndpoint || null,
          confidenceThreshold,
        },
      });
    } else {
      config = await prisma.aiConfig.create({
        data: {
          purpose: 'chat',
          openaiApiKey,
          openaiModel,
          customEndpoint: customEndpoint || null,
          confidenceThreshold,
        },
      });
    }

    return res.json({
      status: 'success',
      aiConfig: config ? serializeDecimals({
        openaiApiKey: config.openaiApiKey,
        openaiModel: config.openaiModel,
        customEndpoint: config.customEndpoint,
        confidenceThreshold: config.confidenceThreshold,
      }) : null,
    });
  })
);

// 更新集成配置
router.put(
  '/integration-config',
  asyncHandler(async (req, res) => {
    const {
      whatsappAccessToken,
      whatsappPhoneNumberId,
      whatsappVerifyToken,
      metaAppId,
      metaAppSecret,
    } = req.body;

    if (!whatsappAccessToken || !whatsappPhoneNumberId || !whatsappVerifyToken) {
      return res.status(400).json({ message: t('errors.missing_whatsapp_fields') });
    }

    let config = await prisma.integrationConfig.findFirst();

    if (config) {
      config = await prisma.integrationConfig.update({
        where: { id: config.id },
        data: {
          whatsappAccessToken,
          whatsappPhoneNumberId,
          whatsappVerifyToken,
          metaAppId: metaAppId || null,
          metaAppSecret: metaAppSecret || null,
        },
      });
    } else {
      config = await prisma.integrationConfig.create({
        data: {
          whatsappAccessToken,
          whatsappPhoneNumberId,
          whatsappVerifyToken,
          metaAppId: metaAppId || null,
          metaAppSecret: metaAppSecret || null,
        },
      });
    }

    return res.json({ status: 'success' });
  })
);

export default router;
