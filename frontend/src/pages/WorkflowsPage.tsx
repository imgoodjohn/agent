import { Tabs } from 'antd'
import WorkflowSettings from '../components/WorkflowSettings'
import WorkflowExecutions from '../components/WorkflowExecutions'

export default function WorkflowsPage() {
  return (
    <Tabs
      defaultActiveKey="rules"
      items={[
        {
          key: 'rules',
          label: '规则配置',
          children: <WorkflowSettings />,
        },
        {
          key: 'executions',
          label: '执行结果',
          children: <WorkflowExecutions />,
        },
      ]}
    />
  )
}
