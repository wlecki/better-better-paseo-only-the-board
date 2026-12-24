import { SHEET_EDGE } from "../../ui/tokens/sheet";
import { Platform, Pressable, View, type GestureResponderEvent } from "react-native";
import type { PluginTheme } from "@getpaseo/plugin";
import { Icon, Modal } from "@getpaseo/plugin/client/ui";
import { selectionColorProps, pluginRoot } from "../../components/text-selection";
import { useHover } from "../../ui/use-hover";
import { hoverFill } from "../hover-fill";
import type { TasksLanguage } from "../i18n";
import { TaskText as Text, HOST_FONT as F, HOST_LINE } from "../typography";
import { cardStrings } from "./strings";
import type { TaskTokens } from "./tokens";

/**
 * "View plan" beside a plan request's title: the card shows only the plan's
 * title, and this opens the whole plan. A press stops at the button, so the
 * card under it is not chosen too.
 */
export function PlanViewButton(props: {
  tokens: TaskTokens;
  language: TasksLanguage;
  /** The title line's height: the button sits on its first line. */
  lineHeight: number;
  onPress(): void;
  testID?: string;
}) {
  const { hovered, hoverProps } = useHover();
  const label = cardStrings(props.language).viewPlan;
  const color = hovered ? props.tokens.foreground : props.tokens.foregroundMuted;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={Platform.OS === "web" ? 4 : 10}
      onHoverIn={hoverProps.onHoverIn}
      onHoverOut={hoverProps.onHoverOut}
      onPress={(event: GestureResponderEvent) => {
        event.stopPropagation();
        props.onPress();
      }}
      style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 4, minHeight: props.lineHeight, flexShrink: 0, borderRadius: 6, backgroundColor: hoverFill(props.tokens.card.background, props.tokens.foreground, hovered, pressed, "transparent") })}
      testID={props.testID}
    >
      <Icon name="FileText" size={13} color={color} />
      <Text numberOfLines={1} style={{ fontSize: F.sm, fontWeight: "500", color }}>{label}</Text>
    </Pressable>
  );
}

export function TaskPlanDialog(props: {
  text: string;
  theme: PluginTheme;
  language: TasksLanguage;
  touch?: boolean;
  onClose(): void;
}) {
  return (
    <Modal title={cardStrings(props.language).planRequest} open onOpenChange={(open) => { if (!open) props.onClose(); }}>
      <Modal.Content contentContainerStyle={props.touch ? { paddingHorizontal: SHEET_EDGE } : undefined}>
        <View {...pluginRoot} testID="task-plan-dialog">
          <Text selectable {...selectionColorProps()} style={{ fontSize: F.base, lineHeight: HOST_LINE.base, color: props.theme.colors.foreground }}>{props.text}</Text>
        </View>
      </Modal.Content>
    </Modal>
  );
}
