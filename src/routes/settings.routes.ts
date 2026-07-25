import { Router, Request } from 'express';
import { authenticate } from '../middleware/auth';
import prisma from '../config/database';
import { asyncHandler } from '../middleware/errorHandler';
import { t } from '../utils/i18n';
import { serializeDecimals } from '../utils/serialize';

const router = Router();

function getWebhookUrl(req: Request): string {
  if (process.env.PUBLIC_HOST) {
    return `${process.env.PUBLIC_HOST.replace(/\/$/, '')}/api/whatsapp/webhook`;
  }
  const proto = (req.headers['x-forwarded-proto'] as string) || req.protocol;
  const host = (req.headers['x-forwarded-host'] as string) || req.headers.host || req.get('host') || 'localhost';
  return `${proto}://${host}/api/whatsapp/webhook`;
}

// 所有路由需要认证
router.use(authenticate);

// 获取配置
router.get(
  '/config',
  asyncHandler(async (req, res) => {
    // 获取 AI 配置
    const aiConfig = await prisma.aiConfig.findFirst({
      where: { purpose: 'chat' },
    });

    // 获取集成配置
    const integrationConfig = await prisma.integrationConfig.findFirst();

    return res.json({
      aiConfig: aiConfig
        ? {
            provider: aiConfig.provider,
            apiKey: aiConfig.apiKey ? `${aiConfig.apiKey.slice(0, 7)}...${aiConfig.apiKey.slice(-4)}` : aiConfig.openaiApiKey ? `${aiConfig.openaiApiKey.slice(0, 7)}...${aiConfig.openaiApiKey.slice(-4)}` : '',
            apiUrl: aiConfig.apiUrl || aiConfig.customEndpoint,
            modelName: aiConfig.modelName || aiConfig.openaiModel,
            openaiApiKey: aiConfig.apiKey || aiConfig.openaiApiKey,
            openaiModel: aiConfig.modelName || aiConfig.openaiModel,
            customEndpoint: aiConfig.apiUrl || aiConfig.customEndpoint,
            confidenceThreshold: aiConfig.confidenceThreshold?.toNumber() || 0.7,
            userPrompt: aiConfig.userPrompt || '',
          }
        : null,
      integrationConfig: integrationConfig
        ? {
            whatsappAccessToken: integrationConfig.whatsappAccessToken,
            whatsappPhoneNumberId: integrationConfig.whatsappPhoneNumberId,
            whatsappVerifyToken: integrationConfig.whatsappVerifyToken,
            metaAppId: integrationConfig.metaAppId,
            metaAppSecret: integrationConfig.metaAppSecret,
            testMode: integrationConfig.testMode,
            webhookUrl: getWebhookUrl(req),
          }
        : {
            webhookUrl: getWebhookUrl(req),
          },
    });
  })
);

// 更新 AI 配置
router.put(
  '/ai-config',
  asyncHandler(async (req, res) => {
    const {
      provider,
      apiKey,
      apiUrl,
      modelName,
      openaiApiKey,
      openaiModel,
      customEndpoint,
      confidenceThreshold,
      temperature,
      maxTokens,
      userPrompt,
    } = req.body;

    const finalApiKey = apiKey || openaiApiKey;
    const finalApiUrl = apiUrl || customEndpoint;
    const finalModelName = modelName || openaiModel;

    if (!finalApiKey || !finalModelName || confidenceThreshold === undefined) {
      return res.status(400).json({ message: t('errors.missing_required_fields') });
    }

    // 查找或创建 chat 配置
    let config = await prisma.aiConfig.findFirst({
      where: { purpose: 'chat' },
    });

    const data = {
      provider: provider || 'openai',
      apiKey: finalApiKey,
      apiUrl: finalApiUrl || null,
      modelName: finalModelName,
      openaiApiKey: finalApiKey,
      openaiModel: finalModelName,
      customEndpoint: finalApiUrl || null,
      confidenceThreshold,
      temperature: temperature ?? null,
      maxTokens: maxTokens ?? null,
      userPrompt: userPrompt || null,
    };

    if (config) {
      config = await prisma.aiConfig.update({ where: { id: config.id }, data });
    } else {
      config = await prisma.aiConfig.create({ data: { purpose: 'chat', ...data } });
    }

    return res.json({
      status: 'success',
      aiConfig: config
        ? serializeDecimals({
            provider: config.provider,
            apiKey: config.apiKey,
            apiUrl: config.apiUrl,
            modelName: config.modelName,
            openaiApiKey: config.openaiApiKey,
            openaiModel: config.openaiModel,
            customEndpoint: config.customEndpoint,
            confidenceThreshold: config.confidenceThreshold,
            userPrompt: config.userPrompt || '',
          })
        : null,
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
      testMode,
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
          testMode: testMode ?? false,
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
          testMode: testMode ?? false,
        },
      });
    }

    return res.json({ status: 'success' });
  })
);

// 获取系统环境变量配置
import { getEnv, saveSystemConfig, SYSTEM_CONFIG_KEYS } from '../config/system';

router.get(
  '/system-config',
  asyncHandler(async (_req, res) => {
    const env: Record<string, string> = {};
    for (const key of SYSTEM_CONFIG_KEYS) {
      env[key] = getEnv(key) || '';
    }
    return res.json({ status: 'success', data: { env } });
  })
);

router.put(
  '/system-config',
  asyncHandler(async (req, res) => {
    const { env } = req.body;
    if (typeof env !== 'object' || env === null) {
      return res.status(400).json({ status: 'error', message: 'env object required' });
    }

    const allowed = SYSTEM_CONFIG_KEYS.reduce((acc, key) => {
      if (env[key] !== undefined) {
        acc[key] = String(env[key]);
      }
      return acc;
    }, {} as Record<string, string>);

    await saveSystemConfig(allowed);

    return res.json({ status: 'success', data: { env: allowed } });
  })
);

export default router;
