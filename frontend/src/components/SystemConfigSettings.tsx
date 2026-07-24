import { useState, useEffect } from 'react'
import { Form, Input, Button, Card, Alert, message, Collapse, Space, Tag, Popover, Typography } from 'antd'
import api from '../utils/api'

interface EnvMeta {
  label: string
  tooltip?: string
  hotReload: boolean
  sensitive?: boolean
}

const envMeta: Record<string, EnvMeta> = {
  NODE_ENV: { label: '运行环境', tooltip: 'development / production / test。修改后通常需要重启。', hotReload: false },
  PORT: { label: '后端端口', tooltip: 'Express 服务监听端口。修改后必须重启服务。', hotReload: false },
  CLUSTER_WORKERS: { label: '工作进程数', tooltip: 'Node.js cluster 工作进程数量。修改后需要重启。', hotReload: false },
  DATABASE_URL: { label: '数据库连接地址', tooltip: 'PostgreSQL 连接字符串。修改后需要重启并重新 push schema。', hotReload: false, sensitive: true },
  DATABASE_CONNECTION_LIMIT: { label: '数据库连接数上限', tooltip: 'Prisma 连接池上限。修改后需要重启。', hotReload: false },
  DATABASE_STATEMENT_TIMEOUT: { label: '数据库语句超时(ms)', tooltip: '单条 SQL 超时时间。修改后需要重启。', hotReload: false },
  JWT_SECRET: { label: 'JWT 密钥', tooltip: '用于签名登录 Token。修改后需要重启，已签发 Token 会失效。', hotReload: false, sensitive: true },
  JWT_EXPIRES_IN: { label: 'JWT 有效期', tooltip: 'Token 过期时间，如 7d、24h。修改后需要重启。', hotReload: false },
  BCRYPT_ROUNDS: { label: 'Bcrypt 加密轮数', tooltip: '密码哈希强度。修改后需要重启。', hotReload: false },
  OPENAI_API_KEY: { label: 'OpenAI API Key', tooltip: 'AI 调用密钥。保存后即时生效（已加载的配置会重新读取）。', hotReload: true, sensitive: true },
  OPENAI_MODEL: { label: 'AI 模型', tooltip: '默认对话模型，如 gpt-4o。保存后即时生效。', hotReload: true },
  OPENAI_BASE_URL: { label: 'OpenAI 自定义端点', tooltip: '兼容 OpenAI 的第三方端点，留空使用官方。保存后即时生效。', hotReload: true },
  OPENAI_AUDIO_MODEL: { label: '语音模型', tooltip: '语音转文字使用的模型。保存后即时生效。', hotReload: true },
  EMAIL_PROVIDER: { label: '邮件服务商', tooltip: '如 sendgrid / smtp。保存后即时生效。', hotReload: true },
  EMAIL_FROM: { label: '发件人地址', tooltip: '系统邮件发件人。保存后即时生效。', hotReload: true },
  EMAIL_API_KEY: { label: '邮件 API Key', tooltip: 'SendGrid 等 API 密钥。', hotReload: true, sensitive: true },
  SMTP_HOST: { label: 'SMTP 主机', tooltip: 'SMTP 服务器地址。', hotReload: true },
  SMTP_PORT: { label: 'SMTP 端口', tooltip: 'SMTP 服务器端口。', hotReload: true },
  SMTP_SECURE: { label: 'SMTP 使用 TLS', tooltip: 'true / false。', hotReload: true },
  SMTP_USER: { label: 'SMTP 用户名', tooltip: 'SMTP 登录用户名。', hotReload: true },
  SMTP_PASS: { label: 'SMTP 密码', tooltip: 'SMTP 登录密码。', hotReload: true, sensitive: true },
  STORAGE_TYPE: { label: '存储类型', tooltip: 'local / s3。修改文件上传目标。', hotReload: true },
  STORAGE_PATH: { label: '本地存储路径', tooltip: '上传文件本地保存目录。', hotReload: true },
  S3_ENDPOINT: { label: 'S3 端点', tooltip: '对象存储服务地址。', hotReload: true },
  S3_BUCKET: { label: 'S3 Bucket', tooltip: '存储桶名称。', hotReload: true },
  S3_ACCESS_KEY: { label: 'S3 Access Key', tooltip: '对象存储 Access Key。', hotReload: true, sensitive: true },
  S3_SECRET_KEY: { label: 'S3 Secret Key', tooltip: '对象存储 Secret Key。', hotReload: true, sensitive: true },
  S3_REGION: { label: 'S3 区域', tooltip: '对象存储区域，如 us-east-1。', hotReload: true },
  META_GRAPH_API_URL: { label: 'Meta Graph API 地址', tooltip: 'Graph API 基础 URL。保存后即时生效。', hotReload: true },
  WHATSAPP_API_VERSION: { label: 'WhatsApp API 版本', tooltip: '如 v18.0。保存后即时生效。', hotReload: true },
  WHATSAPP_QUEUE_CONCURRENCY: { label: 'WhatsApp 队列并发', tooltip: '同时处理的消息任务数。保存后即时生效。', hotReload: true },
  WHATSAPP_MESSAGE_MERGE_WINDOW_MS: { label: '消息合并窗口(ms)', tooltip: '合并连续客户消息的时间窗口。保存后即时生效。', hotReload: true },
  ADMIN_EMAIL: { label: '管理员邮箱', tooltip: '日报/导出收件人。保存后即时生效。', hotReload: true },
  BACKUP_RETENTION_DAYS: { label: '备份保留天数', tooltip: '自动数据库备份文件保留天数。保存后即时生效。', hotReload: true },
  RATE_LIMIT_WINDOW_MS: { label: '限流窗口(ms)', tooltip: '请求限流时间窗口。修改后需要重启。', hotReload: false },
  RATE_LIMIT_MAX_REQUESTS: { label: '限流最大请求数', tooltip: '每个窗口内最大请求数。修改后需要重启。', hotReload: false },
  DEBUG_MODE: { label: '调试模式', tooltip: 'true / false。影响日志详细程度。保存后即时生效。', hotReload: true },
  WORKFLOW_ENABLED: { label: '启用工作流', tooltip: 'true / false。控制自动工作流是否执行。保存后即时生效。', hotReload: true },
}

export default function SystemConfigSettings() {
  const [form] = Form.useForm()
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)

  const load = async () => {
    setLoading(true)
    try {
      const res = await api.get('/settings/system-config')
      form.setFieldsValue(res.data.env)
    } catch {
      message.error('加载系统配置失败')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
  }, [])

  const handleSave = async (values: Record<string, string>) => {
    setSaving(true)
    try {
      await api.put('/settings/system-config', { env: values })
      message.success('系统配置已保存')
    } catch {
      message.error('保存失败')
    } finally {
      setSaving(false)
    }
  }

  const groups = [
    {
      key: 'server',
      label: '服务器',
      keys: ['NODE_ENV', 'PORT', 'CLUSTER_WORKERS'],
    },
    {
      key: 'db',
      label: '数据库',
      keys: ['DATABASE_URL', 'DATABASE_CONNECTION_LIMIT', 'DATABASE_STATEMENT_TIMEOUT'],
    },
    {
      key: 'auth',
      label: '认证',
      keys: ['JWT_SECRET', 'JWT_EXPIRES_IN', 'BCRYPT_ROUNDS'],
    },
    {
      key: 'ai',
      label: 'AI',
      keys: ['OPENAI_API_KEY', 'OPENAI_MODEL', 'OPENAI_BASE_URL', 'OPENAI_AUDIO_MODEL'],
    },
    {
      key: 'email',
      label: '邮件 / 存储',
      keys: [
        'EMAIL_PROVIDER',
        'EMAIL_FROM',
        'EMAIL_API_KEY',
        'SMTP_HOST',
        'SMTP_PORT',
        'SMTP_SECURE',
        'SMTP_USER',
        'SMTP_PASS',
        'STORAGE_TYPE',
        'STORAGE_PATH',
        'S3_ENDPOINT',
        'S3_BUCKET',
        'S3_ACCESS_KEY',
        'S3_SECRET_KEY',
        'S3_REGION',
      ],
    },
    {
      key: 'meta',
      label: 'Meta / WhatsApp',
      keys: [
        'META_GRAPH_API_URL',
        'WHATSAPP_API_VERSION',
        'WHATSAPP_QUEUE_CONCURRENCY',
        'WHATSAPP_MESSAGE_MERGE_WINDOW_MS',
      ],
    },
    {
      key: 'misc',
      label: '其他',
      keys: ['ADMIN_EMAIL', 'RATE_LIMIT_WINDOW_MS', 'RATE_LIMIT_MAX_REQUESTS', 'DEBUG_MODE', 'WORKFLOW_ENABLED'],
    },
  ]

  const renderLabel = (key: string) => {
    const meta = envMeta[key]
    const title = meta?.label || key
    const content = (
      <div style={{ maxWidth: 320 }}>
        <div>{meta?.tooltip || '系统环境变量'}</div>
        <div style={{ marginTop: 8 }}>
          <Tag color={meta?.hotReload ? 'green' : 'orange'}>
            {meta?.hotReload ? '保存后即时生效' : '需要重启服务'}
          </Tag>
        </div>
      </div>
    )
    return (
      <Popover title={title} content={content}>
        <span style={{ cursor: 'pointer', borderBottom: '1px dashed #999' }}>
          {title}
          <Typography.Text type="secondary" style={{ marginLeft: 8, fontSize: 12 }}>
            ({key})
          </Typography.Text>
        </span>
      </Popover>
    )
  }

  return (
    <Card loading={loading} title="系统环境变量" extra={<Tag color="orange">部分项需重启生效</Tag>}>
      <Alert
        type="warning"
        showIcon
        message="配置已持久化到数据库（SystemConfig）。即时生效的变量由运行时主动读取；端口、数据库、JWT 等基础项需要重启服务后才能生效。"
        style={{ marginBottom: 16 }}
      />
      <Form form={form} layout="vertical" onFinish={handleSave}>
        <Collapse defaultActiveKey={['server', 'auth', 'ai', 'email', 'meta', 'misc']}>
          {groups.map((group) => (
            <Collapse.Panel header={group.label} key={group.key}>
              <Space direction="vertical" style={{ width: '100%' }}>
                {group.keys.map((key) => (
                  <Form.Item key={key} name={key} label={renderLabel(key)} style={{ marginBottom: 8 }}>
                    {envMeta[key]?.sensitive ? (
                      <Input.Password placeholder="******" />
                    ) : (
                      <Input placeholder="" />
                    )}
                  </Form.Item>
                ))}
              </Space>
            </Collapse.Panel>
          ))}
        </Collapse>
        <Form.Item style={{ marginTop: 16 }}>
          <Button type="primary" htmlType="submit" loading={saving}>
            保存
          </Button>
        </Form.Item>
      </Form>
    </Card>
  )
}
