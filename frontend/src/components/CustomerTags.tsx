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

export function isSkuTag(tag: string): boolean {
  return tag.toLowerCase().startsWith('sku:')
}

export function getTagColor(tagId: string): string {
  if (isSkuTag(tagId)) return 'gold'
  if (tagId === 'vip') return 'red'
  if (tagId === 'whatsapp' || tagId === 'new_customer') return 'green'
  return 'blue'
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
          const display = def?.name || (isSkuTag(tagId) ? tagId.slice(4) : tagId)
          const color = def?.color || getTagColor(tagId)
          return (
            <Tag key={tagId} color={color} style={{ fontSize: size === 'small' ? 11 : undefined }}>
              {isSkuTag(tagId) ? 'SKU: ' : ''}{display}
            </Tag>
          )
        })}
      </Space>
    </div>
  )
}
