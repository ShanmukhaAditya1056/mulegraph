import 'package:flutter/widgets.dart';

/// QA only: gives [child] a stable automation identifier. Flutter exposes it to
/// Android as the view's resource-id, which UiAutomator2/Appium can select on.
/// Nothing visible changes. Names are `<screen>_<element>` in snake_case and are
/// listed in automation/testids/android.json.
///
/// For a TextField the id lands on the editable node itself; for buttons it
/// lands on a wrapper node with the same bounds as the button.
Widget testId(String? id, Widget child) => id == null ? child : Semantics(identifier: id, child: child);
