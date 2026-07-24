import { useState } from 'react'
import { Popover, Button } from 'antd'
import { EyeOutlined } from '@ant-design/icons'
import CustomerInfo from './CustomerInfo'

export default function CustomerPopover({ customerId, children }: { customerId: string; children?: React.ReactNode }) {
  const [open, setOpen] = useState(false)
  return (
    <Popover
      open={open}
      onOpenChange={setOpen}
      trigger="click"
      placement="right"
      overlayStyle={{ width: 400, maxWidth: '90vw' }}
      content={
        <div style={{ maxHeight: 480, overflowY: 'auto' }}>
          <CustomerInfo customerId={customerId} />
        </div>
      }
    >
      {children || (
        <Button type="link" size="small" icon={<EyeOutlined />} style={{ padding: 0, height: 'auto' }}>
          {customerId}
        </Button>
      )}
    </Popover>
  )
}
