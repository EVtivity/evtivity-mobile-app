// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import React from 'react';
import { View, Pressable, ScrollView } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Send } from '@/components/icons';
import { AiCaseStatus } from '@/components/support/AiCaseStatus';
import { AssistantMessage } from '@/components/support/AssistantMessage';
import { MessageBubble } from '@/components/support/MessageBubble';
import {
  Text,
  Badge,
  Card,
  Input,
  Spinner,
  EmptyState,
  LoadError,
  ScreenBackground,
  BackButton,
  Button,
  useApiErrorToast,
  useConfirm,
  KeyboardAvoider,
} from '@/components/ui';
import { hsl, useSurfaceTextVars } from '@/lib/theme';
import { cn } from '@/lib/cn';
import { formatDate } from '@/lib/format';
import { isCaseEnded, useCloseCase, useSupportCase, useReplyCase } from '@/features/support';
import { supportCaseStatusVariant } from '@/lib/status-variants';
import { useDraft } from '@/lib/draft';

export default function SupportCaseDetailScreen(): React.JSX.Element {
  const surfaceVars = useSurfaceTextVars();
  const { t } = useTranslation();
  const showApiError = useApiErrorToast();
  const { id } = useLocalSearchParams<{ id: string }>();
  const caseId = id ?? '';

  const detail = useSupportCase(caseId);
  const reply = useReplyCase(caseId);
  const closeCase = useCloseCase(caseId);
  const confirm = useConfirm();

  const [text, setText] = useDraft(`support-reply:${caseId}`, '');
  const scrollRef = React.useRef<ScrollView>(null);

  const messages = detail.data?.messages ?? [];
  const ai = detail.data?.ai;
  // The suggested driver actions belong to the latest automatic answer.
  const lastAssistantId = messages.reduce<number | undefined>(
    (last, m) => (m.senderType === 'assistant' ? m.id : last),
    undefined,
  );

  React.useEffect(() => {
    if (messages.length > 0) {
      requestAnimationFrame(() => scrollRef.current?.scrollToEnd({ animated: true }));
    }
  }, [messages.length]);

  const onSend = async (): Promise<void> => {
    const body = text.trim();
    if (body.length === 0) return;
    try {
      await reply.mutateAsync(body);
      // What was typed while the message was on its way stays.
      setText((typed) => (typed.trim() === body ? '' : typed));
      // useReplyCase invalidates this case on success, which refetches it.
    } catch (err) {
      showApiError(err);
    }
  };

  const ended = isCaseEnded(detail.data?.status);

  const onClose = async (): Promise<void> => {
    const ok = await confirm({
      title: t('support.closeConfirmTitle'),
      message: t('support.closeConfirmDescription'),
      confirmText: t('support.closeCase'),
    });
    if (!ok) return;
    try {
      await closeCase.mutateAsync();
    } catch (err) {
      showApiError(err);
    }
  };

  return (
    <ScreenBackground edges={['top']}>
      <KeyboardAvoider>
        <View className="px-4 pb-2 pt-4">
          <BackButton />
          <View className="mt-1 flex-row items-center gap-2">
            <View className="flex-1">
              <Text variant="h3" numberOfLines={1}>
                {detail.data?.subject ?? t('support.title')}
              </Text>
              {detail.data != null ? (
                <Text className="text-xs text-muted-foreground">{detail.data.caseNumber}</Text>
              ) : null}
            </View>
            {detail.data != null ? (
              <Badge
                label={t(`support.status.${detail.data.status}`, {
                  defaultValue: detail.data.status,
                })}
                variant={supportCaseStatusVariant(detail.data.status)}
              />
            ) : null}
          </View>
        </View>

        {detail.data != null ? (
          <View className="px-4 pb-2">
            <Card flat className="gap-1">
              <View className="flex-row items-center justify-between">
                <Text className="text-xs text-muted-foreground">
                  {t(`support.categories.${detail.data.category}`, {
                    defaultValue: detail.data.category,
                  })}
                </Text>
                <Text className="text-xs text-muted-foreground">
                  {formatDate(detail.data.createdAt)}
                </Text>
              </View>
              {detail.data.stationName != null ? (
                <Text className="text-xs text-muted-foreground">
                  {t('support.station')}: {detail.data.stationName}
                </Text>
              ) : null}
            </Card>
            {!ended ? (
              <Button
                testID="support-close-case"
                title={t('support.closeCase')}
                variant="outline"
                size="sm"
                loading={closeCase.isPending}
                onPress={() => void onClose()}
                className="mt-2 self-start"
              />
            ) : null}
          </View>
        ) : null}

        {detail.isLoading ? (
          <Spinner />
        ) : detail.data == null ? (
          <LoadError
            error={detail.error}
            onRetry={() => void detail.refetch()}
            notFound={<EmptyState title={t('errors.SUPPORT_CASE_NOT_FOUND')} />}
          />
        ) : (
          <ScrollView
            ref={scrollRef}
            contentContainerClassName="px-4 py-4 gap-3"
            keyboardShouldPersistTaps="handled"
          >
            {messages.map((m) =>
              m.senderType === 'assistant' ? (
                <AssistantMessage
                  key={m.id}
                  message={m}
                  {...(m.id === lastAssistantId && ai != null
                    ? { driverActions: ai.driverActions }
                    : {})}
                />
              ) : (
                <MessageBubble key={m.id} message={m} />
              ),
            )}
            {ai != null ? <AiCaseStatus caseId={caseId} ai={ai} /> : null}
          </ScrollView>
        )}

        {/* A resolved or closed case keeps the reply box: a message reopens it. */}
        {detail.data != null ? (
          <View style={surfaceVars} className="border-t border-white/15 bg-card/[0.7]">
            {ended ? (
              <Text
                testID="support-reopen-note"
                className="px-4 pt-2 text-xs text-muted-foreground"
              >
                {t('support.reopenNote')}
              </Text>
            ) : null}
            <View className="flex-row items-end gap-2 px-4 py-2">
              {/* The input starts at the 52px of the send button and grows;
                  items-end keeps the button on the input's bottom edge. */}
              <Input
                testID="support-reply-input"
                accessibilityLabel={t('support.message')}
                value={text}
                onChangeText={setText}
                placeholder={t('support.message')}
                multiline
                className="max-h-28 flex-1"
              />
              <Pressable
                testID="support-reply-send"
                accessibilityRole="button"
                accessibilityLabel={t('support.send')}
                onPress={() => void onSend()}
                disabled={text.trim().length === 0 || reply.isPending}
                className={cn(
                  'h-[52px] w-[52px] shrink-0 items-center justify-center rounded-xl bg-primary',
                  (text.trim().length === 0 || reply.isPending) && 'opacity-50',
                )}
              >
                <Send size={20} color={hsl('primaryForeground')} />
              </Pressable>
            </View>
          </View>
        ) : null}
      </KeyboardAvoider>
    </ScreenBackground>
  );
}
