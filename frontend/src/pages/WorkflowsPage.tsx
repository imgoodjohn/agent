import { Tabs } from 'antd'
import WorkflowSettings from '../components/WorkflowSettings'
import WorkflowExecutions from '../components/WorkflowExecutions'
import WorkflowCanvas from '../components/WorkflowCanvas'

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
          key: 'canvas',
          label: '流程画布',
          children: <WorkflowCanvas />,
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
