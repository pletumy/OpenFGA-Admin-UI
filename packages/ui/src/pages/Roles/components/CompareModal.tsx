import { CheckOutlined } from '@ant-design/icons';
import { EVERYONE, humanize, permKey } from '@utils/roles';
import { Modal, Table, Typography } from 'antd';
import type { ColumnsType } from 'antd/es/table';

const { Text } = Typography;

interface CompareModalProps {
  open: boolean;
  onClose: () => void;
  roles: string[];
  modules: string[];
  relations: string[];
  matrix: Map<string, Set<string>>;
}

export function CompareModal({
  open,
  onClose,
  roles,
  modules,
  relations,
  matrix,
}: CompareModalProps) {
  const rows = [EVERYONE, ...roles];
  const used = new Set([...matrix.values()].flatMap((s) => [...s]));

  const groups: ColumnsType<string> = modules
    .map((id) => {
      const rels = relations.filter((r) => used.has(permKey(`module:${id}`, r)));
      return {
        title: humanize(id),
        key: id,
        children: rels.map((rel) => ({
          title: humanize(rel),
          key: `${id}#${rel}`,
          width: 96,
          align: 'center' as const,
          render: (_: unknown, role: string) =>
            matrix.get(role)?.has(permKey(`module:${id}`, rel)) ? (
              <CheckOutlined aria-label="Granted" />
            ) : (
              <Text type="secondary">·</Text>
            ),
        })),
      };
    })
    .filter((g) => g.children.length > 0);

  return (
    <Modal
      open={open}
      onCancel={onClose}
      footer={null}
      width="min(1200px, 95vw)"
      title="Compare roles"
      destroyOnHidden
    >
      <Table
        size="small"
        bordered
        pagination={false}
        rowKey={(r) => r}
        dataSource={rows}
        scroll={{ x: 'max-content', y: '60vh' }}
        columns={[
          {
            title: 'Role',
            key: 'role',
            fixed: 'left',
            width: 160,
            render: (_, role: string) =>
              role === EVERYONE ? <Text strong>Everyone</Text> : <Text code>{role}</Text>,
          },
          ...groups,
        ]}
      />
    </Modal>
  );
}
