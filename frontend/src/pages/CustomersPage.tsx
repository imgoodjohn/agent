import { useState, useEffect } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Table, Button, Input, Space, Modal, Form, message, Card, Select } from 'antd'
import { SearchOutlined, PlusOutlined, EditOutlined, DeleteOutlined, EyeOutlined } from '@ant-design/icons'
import api from '../utils/api'
import { formatLocalTime } from '../utils/time'
import type { ColumnsType } from 'antd/es/table'
import CustomerDetailModal from '../components/CustomerDetailModal'
import CustomerTags from '../components/CustomerTags'

interface TagDef {
  id: string
  name: string
  color?: string | null
}

interface Customer {
  id: string
  phoneNumber: string
  name?: string
  email?: string
  tags: string[]
  createdAt: string
  conversationCount?: number
  orderCount?: number
}

export default function CustomersPage() {
  const [customers, setCustomers] = useState<Customer[]>([])
  const [loading, setLoading] = useState(false)
  const [searchText, setSearchText] = useState('')
  const [tagFilter, setTagFilter] = useState<string[]>([])
  const [tagDefs, setTagDefs] = useState<TagDef[]>([])
  const [intentFilter, setIntentFilter] = useState<string | undefined>(undefined)
  const [modalVisible, setModalVisible] = useState(false)
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null)
  const [detailCustomerId, setDetailCustomerId] = useState<string | null>(null)
  const [form] = Form.useForm()
  const [searchParams, setSearchParams] = useSearchParams()

  useEffect(() => {
    const cid = searchParams.get('customerId')
    if (cid) setDetailCustomerId(cid)
  }, [searchParams])

  const loadTagDefs = async () => {
    try {
      const res = await api.get('/tags')
      setTagDefs(res.data.tags || [])
    } catch {
      message.error('加载标签失败')
    }
  }

  const loadCustomers = async () => {
    setLoading(true)
    try {
      const response = await api.get('/customers', {
        params: {
          search: searchText || undefined,
          tags: tagFilter.length ? tagFilter.join(',') : undefined,
          intent: intentFilter || undefined,
        },
      })
      setCustomers(response.data.customers)
    } catch (error) {
      message.error('加载失败')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadTagDefs()
    loadCustomers()
  }, [])

  const handleEdit = (customer: Customer) => {
    setEditingCustomer(customer)
    form.setFieldsValue({
      name: customer.name,
      email: customer.email,
      notes: (customer as any).notes,
      tags: customer.tags || [],
    })
    setModalVisible(true)
  }

  const handleDelete = (id: string) => {
    Modal.confirm({
      title: '确认删除',
      content: '删除客户将同时删除所有相关会话和订单，确定继续？',
      onOk: async () => {
        try {
          await api.delete(`/customers/${id}`)
          message.success('删除成功')
          loadCustomers()
        } catch (error) {
          message.error('删除失败')
        }
      },
    })
  }

  const handleSubmit = async () => {
    try {
      const values = await form.validateFields()
      const data = {
        ...values,
        tags: values.tags || [],
      }

      if (editingCustomer) {
        await api.put(`/customers/${editingCustomer.id}`, data)
        message.success('更新成功')
      } else {
        await api.post('/customers', { ...data, phoneNumber: values.phoneNumber })
        message.success('创建成功')
      }

      setModalVisible(false)
      form.resetFields()
      setEditingCustomer(null)
      loadCustomers()
    } catch (error) {
      message.error('操作失败')
    }
  }

  const columns: ColumnsType<Customer> = [
    {
      title: '手机号',
      dataIndex: 'phoneNumber',
      key: 'phoneNumber',
      width: 150,
    },
    {
      title: '姓名',
      dataIndex: 'name',
      key: 'name',
      width: 120,
    },
    {
      title: '邮箱',
      dataIndex: 'email',
      key: 'email',
      width: 200,
    },
    {
      title: '标签',
      dataIndex: 'tags',
      key: 'tags',
      render: (tags: string[]) => <CustomerTags tags={tags} size="small" />,
    },
    {
      title: '会话数',
      dataIndex: 'conversationCount',
      key: 'conversationCount',
      width: 100,
      align: 'center',
    },
    {
      title: '订单数',
      dataIndex: 'orderCount',
      key: 'orderCount',
      width: 100,
      align: 'center',
    },
    {
      title: '注册时间',
      dataIndex: 'createdAt',
      key: 'createdAt',
      width: 180,
      render: (date: string) => formatLocalTime(date),
    },
    {
      title: '操作',
      key: 'action',
      width: 150,
      fixed: 'right',
      render: (_, record) => (
        <Space>
          <Button
            type="link"
            icon={<EyeOutlined />}
            onClick={() => setDetailCustomerId(record.id)}
          >
            详情
          </Button>
          <Button
            type="link"
            icon={<EditOutlined />}
            onClick={() => handleEdit(record)}
          >
            编辑
          </Button>
          <Button
            type="link"
            danger
            icon={<DeleteOutlined />}
            onClick={() => handleDelete(record.id)}
          >
            删除
          </Button>
        </Space>
      ),
    },
  ]

  const tagOptions = tagDefs.map((t) => ({ label: t.name, value: t.id }))

  return (
    <Card>
      <Space style={{ marginBottom: 16 }}>
        <Input
          placeholder="搜索客户（手机号/姓名/邮箱）"
          prefix={<SearchOutlined />}
          value={searchText}
          onChange={(e) => setSearchText(e.target.value)}
          onPressEnter={loadCustomers}
          style={{ width: 300 }}
        />
        <Select
          mode="multiple"
          placeholder="按标签筛选"
          value={tagFilter}
          onChange={setTagFilter}
          options={tagOptions}
          style={{ width: 220 }}
          allowClear
          showSearch
          optionFilterProp="label"
        />
        <Select
          placeholder="按意向筛选"
          value={intentFilter}
          onChange={setIntentFilter}
          style={{ width: 140 }}
          allowClear
          options={[
            { label: '高意向', value: 'hot_lead' },
            { label: '待付款', value: 'payment' },
            { label: '咨询中', value: 'general_inquiry' },
            { label: '已流失', value: 'lost_customer' },
          ]}
        />
        <Button type="primary" onClick={loadCustomers}>
          搜索
        </Button>
        <Button
          type="primary"
          icon={<PlusOutlined />}
          onClick={() => {
            setEditingCustomer(null)
            form.resetFields()
            setModalVisible(true)
          }}
        >
          新增客户
        </Button>
      </Space>

      <Table
        columns={columns}
        dataSource={customers}
        rowKey="id"
        loading={loading}
        pagination={{ pageSize: 20 }}
        scroll={{ x: 1200 }}
      />

      <Modal
        title={editingCustomer ? '编辑客户' : '新增客户'}
        open={modalVisible}
        onOk={handleSubmit}
        onCancel={() => {
          setModalVisible(false)
          form.resetFields()
          setEditingCustomer(null)
        }}
      >
        <Form form={form} layout="vertical">
          {!editingCustomer && (
            <Form.Item
              name="phoneNumber"
              label="手机号"
              rules={[{ required: true, message: '请输入手机号' }]}
            >
              <Input placeholder="请输入手机号" />
            </Form.Item>
          )}
          <Form.Item name="name" label="姓名">
            <Input placeholder="请输入姓名" />
          </Form.Item>
          <Form.Item
            name="email"
            label="邮箱"
            rules={[{ type: 'email', message: '请输入有效的邮箱' }]}
          >
            <Input placeholder="请输入邮箱" />
          </Form.Item>
          <Form.Item name="notes" label="备注">
            <Input.TextArea rows={3} placeholder="客服备注" />
          </Form.Item>
          <Form.Item name="tags" label="标签">
            <Select
              mode="multiple"
              placeholder="选择标签"
              options={tagOptions}
              allowClear
              showSearch
              optionFilterProp="label"
            />
          </Form.Item>
        </Form>
      </Modal>

      <CustomerDetailModal
        customerId={detailCustomerId}
        onClose={() => {
          setDetailCustomerId(null)
          if (searchParams.get('customerId')) {
            const next = new URLSearchParams(searchParams)
            next.delete('customerId')
            setSearchParams(next, { replace: true })
          }
        }}
      />
    </Card>
  )
}
