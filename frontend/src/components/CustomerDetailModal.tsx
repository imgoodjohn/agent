import { Modal } from 'antd'
import CustomerInfo from './CustomerInfo'

interface Props {
  customerId: string | null
  onClose: () => void
}

export default function CustomerDetailModal({ customerId, onClose }: Props) {
  return (
    <Modal
      open={!!customerId}
      onCancel={onClose}
      footer={null}
      width={800}
      title="客户详情"
      styles={{ body: { maxHeight: '75vh', overflowY: 'auto', padding: '8px 0' } }}
    >
      {customerId && <CustomerInfo customerId={customerId} />}
    </Modal>
  )
}
