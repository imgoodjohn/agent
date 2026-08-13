import { Router, Request } from 'express';
import { authenticate, authorize } from '../middleware/auth';
import prisma from '../config/database';
import { asyncHandler } from '../middleware/errorHandler';
import { t } from '../utils/i18n';
import { serializeDecimals } from '../utils/serialize';
import { AIService } from '../services/ai/aiService';

const router = Router();

function getWebhookUrl(req: Request): string {
  if (process.env.PUBLIC_HOST) {
    return `${process.env.PUBLIC_HOST.replace(/\/$/, '')}/api/whatsapp/webhook`;
  }
  const proto = (req.headers['x-forwarded-proto'] as string) || req.protocol;
  const host = (req.headers['x-forwarded-host'] as string) || req.headers.host || req.get('host') || 'localhost';
  return `${proto}://${host}/api/whatsapp/webhook`;
}

function maskApiKey(value: string | null | undefined): string {
  if (!value || value.length <= 12) return '';
  return `${value.slice(0, 7)}...${value.slice(-4)}`;
}

function isMaskedKey(value: string | undefined): boolean {
  return typeof value === 'string' && (value.includes('...') || value.includes('***'));
}

function serializeAiConfig(config: any) {
  return serializeDecimals({
    purpose: config.purpose,
    provider: config.provider || 'openai',
    hasApiKey: !!(config.apiKey || config.openaiApiKey),
    apiKey: '',
    maskedApiKey: maskApiKey(config.apiKey || config.openaiApiKey),
    apiUrl: config.apiUrl || config.customEndpoint || '',
    modelName: config.modelName || config.openaiModel || '',
    openaiApiKey: '',
    openaiModel: config.modelName || config.openaiModel || '',
    customEndpoint: config.apiUrl || config.customEndpoint || '',
    audioModel: config.audioModel || '',
    imageModel: config.imageModel || '',
    confidenceThreshold: config.confidenceThreshold?.toNumber() || 0.7,
    waitForCustomerMaxSeconds: config.waitForCustomerMaxSeconds ?? 10,
    maxPerToolCalls: config.maxPerToolCalls ?? 3,
    maxCreateOrderRetries: config.maxCreateOrderRetries ?? 2,
    agentMode: config.agentMode || 'unified',
    temperature: config.temperature?.toNumber() ?? 0.7,
    maxTokens: config.maxTokens ?? 1000,
    userPrompt: config.userPrompt || '',
  });
}

// 所有路由需要认证
router.use(authenticate);

// 获取配置
router.get(
  '/config',
  asyncHandler(async (req, res) => {
    // 获取 AI 配置（按用途拆分：业务回复 / 语音识别 / 图像识别）
    const aiConfigs = await prisma.aiConfig.findMany({
      where: { purpose: { in: ['chat', 'voice', 'image', 'embedding'] } },
    });

    const aiConfigMap = aiConfigs.reduce<Record<string, ReturnType<typeof serializeAiConfig>>>(
      (acc, config) => {
        acc[config.purpose] = serializeAiConfig(config);
        return acc;
      },
      {}
    );

    // 获取集成配置
    const integrationConfig = await prisma.integrationConfig.findFirst();

    return res.json({
      aiConfigs: aiConfigMap,
      aiConfig: aiConfigMap.chat || null,
      integrationConfig: integrationConfig
        ? {
            whatsappAccessToken: maskApiKey(integrationConfig.whatsappAccessToken),
            whatsappPhoneNumberId: integrationConfig.whatsappPhoneNumberId,
            whatsappVerifyToken: maskApiKey(integrationConfig.whatsappVerifyToken),
            metaAppId: integrationConfig.metaAppId,
            metaAppSecret: maskApiKey(integrationConfig.metaAppSecret),
            testMode: integrationConfig.testMode,
            webhookUrl: getWebhookUrl(req),
            externalOrderBaseUrl: integrationConfig.externalOrderBaseUrl || '',
            externalOrderAuthType: integrationConfig.externalOrderAuthType || 'bearer',
            externalOrderAuthValue: maskApiKey(integrationConfig.externalOrderAuthValue),
            externalOrderCallbackSecret: maskApiKey(integrationConfig.externalOrderCallbackSecret),
          }
        : {
            webhookUrl: getWebhookUrl(req),
          },
    });
  })
);

// 更新 AI 配置（支持 chat / voice / image / embedding 多用途）
router.put(
  '/ai-config',
  authorize('admin'),
  asyncHandler(async (req, res) => {
    const {
      purpose = 'chat',
      provider,
      apiKey,
      apiUrl,
      modelName,
      openaiApiKey,
      openaiModel,
      customEndpoint,
      audioModel,
      imageModel,
      confidenceThreshold,
      waitForCustomerMaxSeconds,
      maxPerToolCalls,
      maxCreateOrderRetries,
      agentMode,
      temperature,
      maxTokens,
      userPrompt,
    } = req.body;

    const finalPurpose = purpose || 'chat';
    const inputApiKey = apiKey || openaiApiKey;
    const finalApiUrl = apiUrl || customEndpoint;
    const finalModelName = modelName || openaiModel;

    if (!finalModelName) {
      return res.status(400).json({ message: t('errors.missing_required_fields') });
    }

    // 查找或创建当前用途的配置
    let existing = await prisma.aiConfig.findFirst({
      where: { purpose: finalPurpose },
    });

    // 没有现有配置且没有提供新 key，则不允许创建
    if (!existing && (!inputApiKey || isMaskedKey(inputApiKey))) {
      return res.status(400).json({ message: t('errors.missing_required_fields') });
    }

    const data: any = {
      provider: provider || 'openai',
      apiUrl: finalApiUrl || null,
      modelName: finalModelName,
      openaiModel: finalModelName,
      customEndpoint: finalApiUrl || null,
      audioModel: audioModel || null,
      imageModel: imageModel || null,
      confidenceThreshold: confidenceThreshold ?? 0.7,
      waitForCustomerMaxSeconds: waitForCustomerMaxSeconds ?? 10,
      maxPerToolCalls: maxPerToolCalls ?? 3,
      maxCreateOrderRetries: maxCreateOrderRetries ?? 2,
      agentMode: agentMode === 'separate' ? 'separate' : 'unified',
      temperature: temperature ?? null,
      maxTokens: maxTokens ?? null,
      userPrompt: userPrompt || null,
    };

    // 只有真正提供新 key 时才覆盖，避免前端把脱敏值存进去
    if (inputApiKey && !isMaskedKey(inputApiKey)) {
      data.apiKey = inputApiKey;
      data.openaiApiKey = inputApiKey;
    }

    if (existing) {
      existing = await prisma.aiConfig.update({ where: { id: existing.id }, data });
    } else {
      existing = await prisma.aiConfig.create({ data: { purpose: finalPurpose, isActive: true, ...data } });
    }

    // 配置变更后清空缓存，让运行中的服务立即生效
    AIService.invalidateAll();

    return res.json({
      status: 'success',
      aiConfig: existing ? serializeAiConfig(existing) : null,
    });
  })
);

// 更新集成配置
router.put(
  '/integration-config',
  authorize('admin'),
  asyncHandler(async (req, res) => {
    const {
      whatsappAccessToken,
      whatsappPhoneNumberId,
      whatsappVerifyToken,
      metaAppId,
      metaAppSecret,
      testMode,
      externalOrderBaseUrl,
      externalOrderAuthType,
      externalOrderAuthValue,
      externalOrderCallbackSecret,
    } = req.body;

    let config = await prisma.integrationConfig.findFirst();

    const updateData: any = {};
    if (whatsappPhoneNumberId !== undefined) updateData.whatsappPhoneNumberId = whatsappPhoneNumberId || null;
    if (metaAppId !== undefined) updateData.metaAppId = metaAppId || null;
    if (testMode !== undefined) updateData.testMode = !!testMode;
    // 只有真正提供新 token 时才覆盖，避免前端把脱敏值存进去
    if (whatsappAccessToken && !isMaskedKey(whatsappAccessToken)) {
      updateData.whatsappAccessToken = whatsappAccessToken;
    }
    if (whatsappVerifyToken && !isMaskedKey(whatsappVerifyToken)) {
      updateData.whatsappVerifyToken = whatsappVerifyToken;
    }
    if (metaAppSecret && !isMaskedKey(metaAppSecret)) {
      updateData.metaAppSecret = metaAppSecret;
    }
    // 外部订单系统配置
    if (externalOrderBaseUrl !== undefined) updateData.externalOrderBaseUrl = externalOrderBaseUrl || null;
    if (externalOrderAuthType !== undefined) updateData.externalOrderAuthType = externalOrderAuthType || 'bearer';
    if (externalOrderAuthValue && !isMaskedKey(externalOrderAuthValue)) {
      updateData.externalOrderAuthValue = externalOrderAuthValue;
    }
    if (externalOrderCallbackSecret && !isMaskedKey(externalOrderCallbackSecret)) {
      updateData.externalOrderCallbackSecret = externalOrderCallbackSecret;
    }

    if (config) {
      if (Object.keys(updateData).length === 0) {
        return res.status(400).json({ message: t('errors.missing_whatsapp_fields') });
      }
      config = await prisma.integrationConfig.update({
        where: { id: config.id },
        data: updateData,
      });
    } else {
      const hasAnyValue = Object.keys(updateData).some((k) => updateData[k] !== undefined && updateData[k] !== null && updateData[k] !== false);
      if (!hasAnyValue) {
        return res.status(400).json({ message: t('errors.missing_whatsapp_fields') });
      }
      config = await prisma.integrationConfig.create({
        data: { ...updateData, testMode: updateData.testMode ?? false },
      });
    }

    return res.json({ status: 'success' });
  })
);

// SMTP 配置管理
router.get(
  '/smtp-config',
  authorize('admin'),
  asyncHandler(async (_req, res) => {
    const config = await prisma.smtpConfig.findFirst({ where: { isActive: true } });
    if (!config) return res.json({ status: 'success', data: { config: null } });
    return res.json({
      status: 'success',
      data: {
        config: {
          id: config.id,
          host: config.host,
          port: config.port,
          secure: config.secure,
          user: config.user,
          password: maskApiKey(config.password),
          from: config.from,
          isActive: config.isActive,
        },
      },
    });
  })
);

router.put(
  '/smtp-config',
  authorize('admin'),
  asyncHandler(async (req, res) => {
    const { host, port, secure, user, password, from } = req.body;
    if (!host || !port || !from) {
      return res.status(400).json({ status: 'error', message: 'host, port and from are required' });
    }
    const existing = await prisma.smtpConfig.findFirst({ where: { isActive: true } });
    const data: any = {
      host,
      port: Number(port),
      secure: !!secure,
      user: user || '',
      from,
      isActive: true,
    };
    if (password && !isMaskedKey(password)) {
      data.password = password;
    } else if (!existing) {
      return res.status(400).json({ status: 'error', message: 'password is required for new config' });
    }
    const config = existing
      ? await prisma.smtpConfig.update({ where: { id: existing.id }, data })
      : await prisma.smtpConfig.create({ data: { ...data, password: data.password || '' } });
    return res.json({ status: 'success', data: { config: { id: config.id, host: config.host, port: config.port, secure: config.secure, user: config.user, from: config.from } } });
  })
);

// 获取工作流全局开关（给工作流页面用，不涉及敏感 token）
router.get(
  '/workflow-enabled',
  asyncHandler(async (_req, res) => {
    return res.json({ status: 'success', data: { workflowEnabled: getEnv('WORKFLOW_ENABLED') !== 'false' } });
  })
);

// 更新工作流全局开关
router.put(
  '/workflow-enabled',
  authorize('admin'),
  asyncHandler(async (req, res) => {
    const { workflowEnabled } = req.body;
    await saveSystemConfig({ WORKFLOW_ENABLED: String(!!workflowEnabled) });
    return res.json({ status: 'success', data: { workflowEnabled: !!workflowEnabled } });
  })
);

// 获取系统环境变量配置
import { getEnv, saveSystemConfig, SYSTEM_CONFIG_KEYS, PROTECTED_SYSTEM_KEYS } from '../config/system';

router.get(
  '/system-config',
  authorize('admin'),
  asyncHandler(async (_req, res) => {
    const env: Record<string, string> = {};
    for (const key of SYSTEM_CONFIG_KEYS) {
      env[key] = PROTECTED_SYSTEM_KEYS.has(key)
        ? (getEnv(key) ? '***' : '')
        : getEnv(key) || '';
    }
    return res.json({ status: 'success', data: { env } });
  })
);

router.put(
  '/system-config',
  authorize('admin'),
  asyncHandler(async (req, res) => {
    const { env } = req.body;
    if (typeof env !== 'object' || env === null) {
      return res.status(400).json({ status: 'error', message: 'env object required' });
    }

    const protectedKeys = Object.keys(env).filter((key) => PROTECTED_SYSTEM_KEYS.has(key));
    if (protectedKeys.length > 0) {
      return res.status(400).json({
        status: 'error',
        message: `Runtime modification of protected keys is not allowed: ${protectedKeys.join(', ')}`,
      });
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
