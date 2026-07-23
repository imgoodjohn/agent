import { Tag, Space } from 'antd'
import { TagOutlined } from '@ant-design/icons'

interface CustomerTagsProps {
  tags?: string[]
  size?: 'small' | 'default'
  showIcon?: boolean
}

export function isSkuTag(tag: string): boolean {
  return tag.toLowerCase().startsWith('sku:')
}

export function getTagDisplayName(tag: string): string {
  if (isSkuTag(tag)) {
    return tag.slice(4) // strip "sku:" prefix for display
  }
  return tag
}

export function getTagColor(tag: string): string {
  if (isSkuTag(tag)) return 'gold'
  if (tag === 'vip') return 'red'
  if (tag === 'whatsapp' || tag === 'new_customer') return 'green'
  return 'blue'
}

export default function CustomerTags({ tags = [], size = 'default', showIcon = false }: CustomerTagsProps) {
  if (!tags || tags.length === 0) return null

  return (
    <div>
      {showIcon && <TagOutlined style={{ marginRight: 8 }} />}
      <Space size={[0, 8]} wrap>
        {tags.map((tag) => (
          <Tag key={tag} color={getTagColor(tag)} style={{ fontSize: size === 'small' ? 11 : undefined }}>
            {isSkuTag(tag) ? 'SKU: ' : ''}{getTagDisplayName(tag)}
          </Tag>
        ))}
      </Space>
    </div>
  )
}
