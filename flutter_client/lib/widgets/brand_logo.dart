import 'package:flutter/material.dart';

import '../theme/cabinetora_theme.dart';

class BrandLogo extends StatelessWidget {
  final bool compact;
  final bool lightOnDark;

  const BrandLogo({
    super.key,
    this.compact = false,
    this.lightOnDark = true,
  });

  @override
  Widget build(BuildContext context) {
    final textColor =
        lightOnDark ? Colors.white : CabinetoraColors.navy;
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        Container(
          width: compact ? 30 : 40,
          height: compact ? 30 : 40,
          decoration: BoxDecoration(
            color: CabinetoraColors.navy,
            borderRadius: BorderRadius.circular(compact ? 8 : 11),
            border: Border.all(
              color: CabinetoraColors.orange,
              width: 1.5,
            ),
          ),
          child: Icon(
            Icons.view_in_ar_rounded,
            color: CabinetoraColors.orange,
            size: compact ? 18 : 24,
          ),
        ),
        const SizedBox(width: 10),
        Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          mainAxisSize: MainAxisSize.min,
          children: [
            Text(
              'CABINETORA',
              style: TextStyle(
                fontSize: compact ? 15 : 20,
                fontWeight: FontWeight.w800,
                letterSpacing: 1.1,
                color: textColor,
              ),
            ),
            if (!compact)
              const Text(
                'DESIGN • CALCULATE • MANUFACTURE',
                style: TextStyle(
                  fontSize: 9.5,
                  fontWeight: FontWeight.w700,
                  letterSpacing: 1.4,
                  color: CabinetoraColors.orange,
                ),
              ),
          ],
        ),
      ],
    );
  }
}
