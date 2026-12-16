import { Card } from "@astryxdesign/core/Card";
import { Heading } from "@astryxdesign/core/Heading";
import { VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { PERMISSION_TEXT, ROLE_LABEL } from "@/components/admin/labels";
import { useAdminPrincipal } from "@/components/admin/principal";

export function AdminHomePage() {
  const me = useAdminPrincipal();
  return (
    <VStack gap={5}>
      <Heading level={1} className="t-page">Platform console</Heading>
      <Text as="p">
        You are signed in as {me.full_name} ({me.email}). Your platform role is {ROLE_LABEL[me.role]}.
      </Text>
      <Card>
        <VStack gap={2}>
          <Heading level={2}>What your role can do</Heading>
          <ul className="list-disc pl-5 t-body">
            {me.permissions.map((permission) => (
              <li key={permission}>{PERMISSION_TEXT[permission] ?? permission}</li>
            ))}
          </ul>
        </VStack>
      </Card>
      <Text as="p" color="secondary">
        Customer, usage, model and health views arrive in milestone 2 of the console build.
      </Text>
    </VStack>
  );
}
