# Calibration report - Volleyball

Created 2026-11-29T10:12:52+00:00

* tau = 0.2554, d_severe = 0.5262
* w_S = 0.5, w_C = 0.5, C_full = 0.4
* thresholds: Good >= 80, Fair >= 75, Poor >= 25, else Replace
* AUROC healthy vs damaged: 0.851
* Spearman (score vs grade): 0.759
* exact label accuracy: 0.69
* mean score by true grade: {'GOOD': 96.9, 'FAIR': 76.2, 'POOR': 35.0, 'REPLACE': 31.5}

## Confusion matrix

| true \ predicted | GOOD | FAIR | POOR | REPLACE |
|---|---|---|---|---|
| GOOD | 11 | 0 | 0 | 0 |
| FAIR | 4 | 0 | 1 | 1 |
| POOR | 0 | 0 | 4 | 0 |
| REPLACE | 2 | 0 | 1 | 5 |

Measured on the same photos used for fitting - expect slightly lower numbers on new photos.
