import { Card } from "@astryxdesign/core/Card";
import { Heading } from "@astryxdesign/core/Heading";
import { VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { PERMISSION_TEXT, ROLE_LABEL } from "./labels";
import { useAdminPrincipal } from "./principal";

/** Who is signed in and, in plain words, what their platform role lets them do. */
export function RoleSummary() {
  const me = useAdminPrincipal();
  return (
    <Card>
      <VStack gap={2}>
        <Heading level={2}>What your role can do</Heading>
        <Text as="p" color="secondary">
          You are signed in as {me.full_name} ({me.email}). Your platform role is {ROLE_LABEL[me.role]}.
        </Text>
        <ul className="list-disc pl-5 t-body">
          {me.permissions.map((permission) => (
            <li key={permission}>{PERMISSION_TEXT[permission] ?? permission}</li>
          ))}
        </ul>
      </VStack>
    </Card>
  );
}
