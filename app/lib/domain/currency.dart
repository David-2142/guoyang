/// Home currencies supported for conversion (FR-009).
enum Currency {
  usd('USD', r'$', 2),
  cny('CNY', '¥', 2),
  jpy('JPY', '¥', 0),
  eur('EUR', '€', 2);

  const Currency(this.code, this.symbol, this.decimals);

  final String code;
  final String symbol;
  final int decimals;

  static const _euroCountries = {
    'AT', 'BE', 'HR', 'CY', 'EE', 'FI', 'FR', 'DE', 'GR', 'IE', 'IT', //
    'LV', 'LT', 'LU', 'MT', 'NL', 'PT', 'SK', 'SI', 'ES', 'BG',
  };

  /// Default currency for a device country code; USD when not supported.
  static Currency defaultFor(String? countryCode) {
    final c = countryCode?.toUpperCase();
    if (c == 'CN') return Currency.cny;
    if (c == 'JP') return Currency.jpy;
    if (c != null && _euroCountries.contains(c)) return Currency.eur;
    return Currency.usd;
  }

  static Currency? tryParse(String? code) {
    for (final c in Currency.values) {
      if (c.code == code) return c;
    }
    return null;
  }

  /// Formats an amount, e.g. "$2.71", "¥380", "€2.50".
  String format(double amount) {
    final fixed = amount.toStringAsFixed(decimals);
    final parts = fixed.split('.');
    final whole = _groupThousands(parts[0]);
    return parts.length > 1 ? '$symbol$whole.${parts[1]}' : '$symbol$whole';
  }
}

/// Formats won, e.g. "₩12,000".
String formatKrw(int amount) => '₩${_groupThousands(amount.toString())}';

String _groupThousands(String digits) {
  final negative = digits.startsWith('-');
  final d = negative ? digits.substring(1) : digits;
  final buf = StringBuffer();
  for (var i = 0; i < d.length; i++) {
    if (i > 0 && (d.length - i) % 3 == 0) buf.write(',');
    buf.write(d[i]);
  }
  return negative ? '-$buf' : buf.toString();
}
