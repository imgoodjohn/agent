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
      width={720}
      title="客户详情"
    >
      {customerId && <CustomerInfo customerId={customerId} />}
    </Modal>
  )
}
