import { validateRoleCode } from '@utils/roles';
import { Form, Input, Modal, Typography } from 'antd';

const { Text } = Typography;

interface CreateRoleModalProps {
  open: boolean;
  existing: string[];
  onCreate: (code: string) => void;
  onClose: () => void;
}

export function CreateRoleModal({ open, existing, onCreate, onClose }: CreateRoleModalProps) {
  const [form] = Form.useForm<{ code: string }>();

  return (
    <Modal
      title="Create role"
      open={open}
      okText="Create"
      onCancel={onClose}
      onOk={() => form.submit()}
      destroyOnHidden
      afterClose={() => form.resetFields()}
    >
      <Form
        form={form}
        layout="vertical"
        onFinish={({ code }) => {
          onCreate(code.trim());
          onClose();
        }}
      >
        <Form.Item
          name="code"
          label="Role code"
          extra="Used as role:<code>. A role exists in OpenFGA once it has a member or a permission."
          rules={[
            {
              validator: async (_, value: string | undefined) => {
                const error = validateRoleCode((value ?? '').trim(), existing);
                if (error) throw new Error(error);
              },
            },
          ]}
        >
          <Input placeholder="e.g. CS_LEAD" autoFocus />
        </Form.Item>
      </Form>
      <Text type="secondary">Tick permissions after creating it, then save.</Text>
    </Modal>
  );
}
