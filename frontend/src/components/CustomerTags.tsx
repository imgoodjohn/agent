import { useState, useEffect } from 'react'
import { Tag, Space } from 'antd'
import { TagOutlined } from '@ant-design/icons'
import api from '../utils/api'

interface TagDef {
  id: string
  name: string
  color?: string | null
}

interface CustomerTagsProps {
  tags?: string[]
  size?: 'small' | 'default'
  showIcon?: boolean
}

const PREFIX_LABEL: Record<string, { label: string; color: string }> = {
  sku: { label: 'SKU', color: 'gold' },
  phone: { label: '电话', color: 'cyan' },
  intent: { label: '意向', color: 'purple' },
  time: { label: '时间', color: 'orange' },
}

export function isSkuTag(tag: string): boolean {
  return tag.toLowerCase().startsWith('sku:')
}

export function getTagColor(tagId: string): string {
  const lower = tagId.toLowerCase()
  for (const [prefix, { color }] of Object.entries(PREFIX_LABEL)) {
    if (lower.startsWith(`${prefix}:`)) return color
  }
  if (tagId === 'vip') return 'red'
  if (tagId === 'whatsapp' || tagId === 'new_customer') return 'green'
  return 'blue'
}

function getPrefixMeta(tagId: string) {
  const lower = tagId.toLowerCase()
  for (const [prefix, meta] of Object.entries(PREFIX_LABEL)) {
    if (lower.startsWith(`${prefix}:`)) return { prefix, meta, value: tagId.slice(prefix.length + 1) }
  }
  return null
}

export default function CustomerTags({ tags = [], size = 'default', showIcon = false }: CustomerTagsProps) {
  const [tagMap, setTagMap] = useState<Record<string, TagDef>>({})

  useEffect(() => {
    api.get('/tags')
      .then((res: any) => {
        const defs: TagDef[] = res.data.tags || []
        const map: Record<string, TagDef> = {}
        defs.forEach((t) => { map[t.id] = t })
        setTagMap(map)
      })
      .catch(() => {})
  }, [])

  if (!tags || tags.length === 0) return null

  return (
    <div>
      {showIcon && <TagOutlined style={{ marginRight: 8 }} />}
      <Space size={[0, 8]} wrap>
        {tags.map((tagId) => {
          const def = tagMap[tagId]
          // 如果有标签定义，只展示中文 name；没有定义时按 id 推断前缀显示
          if (def) {
            return (
              <Tag key={tagId} color={def.color || getTagColor(tagId)} style={{ fontSize: size === 'small' ? 11 : undefined }}>
                {def.name}
              </Tag>
            )
          }

          const meta = getPrefixMeta(tagId)
          let display = tagId
          let label = ''

          if (meta) {
            label = meta.meta.label
            display = meta.value
          }

          return (
            <Tag key={tagId} color={getTagColor(tagId)} style={{ fontSize: size === 'small' ? 11 : undefined }}>
              {label ? `${label}: ${display}` : display}
            </Tag>
          )
        })}
      </Space>
    </div>
  )
}
