import type { ReactNode } from "react";
import { Badge } from "@astryxdesign/core/Badge";
import { Card } from "@astryxdesign/core/Card";
import { Heading } from "@astryxdesign/core/Heading";
import { MetadataList, MetadataListItem } from "@astryxdesign/core/MetadataList";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Table, TableBody, TableCell, TableHeader, TableHeaderCell, TableRow } from "@astryxdesign/core/Table";
import { Text } from "@astryxdesign/core/Text";

export function ReleasePanel({ title, description, action, children }: {
  title: string; description?: string; action?: ReactNode; children: ReactNode;
}) {
  return (
    <Card className="surface-glass min-w-0" padding={5}>
      <VStack gap={4} className="min-w-0">
        <HStack gap={3} wrap="wrap" hAlign="between" vAlign="center">
          <VStack gap={0.5} className="min-w-0">
            <Heading level={2} className="t-section">{title}</Heading>
            {description && <Text as="p" color="secondary">{description}</Text>}
          </VStack>
          {action}
        </HStack>
        {children}
      </VStack>
    </Card>
  );
}

export function Facts({ items }: { items: [string, ReactNode][] }) {
  return (
    <MetadataList>
      {items.map(([label, value]) => (
        <MetadataListItem key={label} label={label}>
          {value ?? <Text type="supporting">Unavailable</Text>}
        </MetadataListItem>
      ))}
    </MetadataList>
  );
}

export function Status({ value }: { value: string | null | undefined }) {
  const tones = {
    ready: "success", succeeded: "success", completed: "success", passed: "success", active: "success",
    degraded: "warning", pending: "warning", queued: "warning", insufficient_data: "warning",
    running: "info", failed: "error", rejected: "error",
  } as const;
  const tone = value && value in tones ? tones[value as keyof typeof tones] : "neutral";
  return <Badge label={value ? words(value) : "Unavailable"} variant={tone} />;
}

export function Identifier({ value }: { value?: string | null }) {
  return value
    ? <Text type="code" hasTabularNumbers wordBreak="break-word">{value}</Text>
    : <Text type="supporting">Unavailable</Text>;
}

export function DataRows({ label, headers, rows, empty }: {
  label: string; headers: string[]; rows: { id: string; cells: ReactNode[] }[]; empty: string;
}) {
  if (!rows.length) return <Text as="p" color="secondary">{empty}</Text>;
  return (
    <VStack as="section" aria-label={label} tabIndex={0} className="surface focus-ring min-w-0 max-w-full overflow-x-auto rounded-lg">
      <Table>
        <TableHeader>
          <TableRow>{headers.map((header) => <TableHeaderCell key={header}>{header}</TableHeaderCell>)}</TableRow>
        </TableHeader>
        <TableBody>
          {rows.map(({ id, cells }) => (
            <TableRow key={id}>
              {cells.map((cell, index) => <TableCell key={headers[index]}>{cell ?? "Unavailable"}</TableCell>)}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </VStack>
  );
}

function words(value: string) {
  return value.replace(/_/g, " ").replace(/^[a-z]/, (letter) => letter.toUpperCase());
}
