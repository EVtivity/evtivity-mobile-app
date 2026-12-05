// Copyright (c) 2024-2026 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import React from 'react';
import { View } from 'react-native';
import { Text } from '@/components/ui';
import { legalHtmlBlocks } from '@/lib/legal-html';

/**
 * A legal document's text as native text: its headings, paragraphs and list
 * items. The HTML is never rendered as HTML (`legalHtmlBlocks` keeps the text only).
 */
export function LegalText({ html, testID }: { html: string; testID?: string }): React.JSX.Element {
  const blocks = React.useMemo(() => legalHtmlBlocks(html), [html]);
  return (
    <View testID={testID} className="gap-2">
      {blocks.map((block, i) => {
        if (block.kind === 'heading') {
          return (
            <Text key={i} variant="title" className="mt-1">
              {block.text}
            </Text>
          );
        }
        if (block.kind === 'item') {
          return (
            <View key={i} className="flex-row gap-2 pl-2">
              <Text className="w-5 text-sm">{block.marker}</Text>
              <Text className="flex-1 text-sm leading-5">{block.text}</Text>
            </View>
          );
        }
        return (
          <Text key={i} className="text-sm leading-5">
            {block.text}
          </Text>
        );
      })}
    </View>
  );
}
