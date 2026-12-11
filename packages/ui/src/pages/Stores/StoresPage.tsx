import { LogoutOutlined, ReloadOutlined, RightOutlined } from '@ant-design/icons';
import { type OpenfgaStore, signOut, useEnvStores, useSession } from '@api/session';
import { useConnectionStore } from '@store/connectionStore';
import { Alert, Button, Empty, List, Skeleton, Tag, Typography, theme } from 'antd';
import { useNavigate } from 'react-router-dom';

const { Title, Text } = Typography;

const shortId = (id: string) => (id.length > 12 ? `${id.slice(0, 6)}…${id.slice(-4)}` : id);

export default function StoresPage() {
  const navigate = useNavigate();
  const { token } = theme.useToken();
  const { data: session } = useSession();
  const { data: stores, isLoading, isError, error, refetch, isFetching } = useEnvStores(true);
  const { envStore, selectEnvStore } = useConnectionStore();

  const open = (store: OpenfgaStore) => {
    selectEnvStore({ id: store.id, name: store.name });
    navigate('/dashboard');
  };

  return (
    <main
      style={{
        minHeight: '100vh',
        background: token.colorBgLayout,
        display: 'grid',
        placeItems: 'start center',
        padding: '12vh 24px 48px',
      }}
    >
      <div style={{ width: '100%', maxWidth: 560 }}>
        <header
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginBottom: 24,
          }}
        >
          <Text type="secondary">{session?.user?.email}</Text>
          <Button type="text" size="small" icon={<LogoutOutlined />} onClick={signOut}>
            Sign out
          </Button>
        </header>

        <Title level={3} style={{ marginTop: 0 }}>
          Choose a store
        </Title>
        <Text type="secondary">Everything you do next applies to the store you open</Text>

        <div style={{ marginTop: 24 }}>
          {isError ? (
            <Alert
              type="error"
              showIcon
              message="Cannot load stores"
              description={(error as Error).message}
              action={
                <Button
                  size="small"
                  icon={<ReloadOutlined />}
                  loading={isFetching}
                  onClick={() => refetch()}
                >
                  Retry
                </Button>
              }
            />
          ) : isLoading ? (
            <Skeleton active paragraph={{ rows: 3 }} />
          ) : !stores || stores.length === 0 ? (
            <Empty
              image={Empty.PRESENTED_IMAGE_SIMPLE}
              description="This OpenFGA token can see no store"
            />
          ) : (
            <List
              bordered
              style={{ background: token.colorBgContainer }}
              dataSource={stores}
              renderItem={(store) => (
                <List.Item
                  key={store.id}
                  actions={[
                    <Button
                      key="open"
                      type={store.id === envStore?.id ? 'primary' : 'default'}
                      icon={<RightOutlined />}
                      iconPosition="end"
                      onClick={() => open(store)}
                      aria-label={`Open store ${store.name}`}
                    >
                      Open
                    </Button>,
                  ]}
                >
                  <List.Item.Meta
                    title={
                      <>
                        {store.name}
                        {store.id === envStore?.id && (
                          <Tag style={{ marginInlineStart: 8 }} variant="filled">
                            Last used
                          </Tag>
                        )}
                      </>
                    }
                    description={
                      <Text type="secondary" code title={store.id}>
                        {shortId(store.id)}
                      </Text>
                    }
                  />
                </List.Item>
              )}
            />
          )}
        </div>
      </div>
    </main>
  );
}
