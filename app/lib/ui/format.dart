import 'package:intl/intl.dart';

/// Date shown next to prices and rates, e.g. "Nov 30, 2026".
String formatDate(DateTime date) => DateFormat.yMMMd('en').format(date.toLocal());
