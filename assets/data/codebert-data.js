// CodeBERT at the Watering Hole (IEEE EIT 2026): published results.
// No trained model or per-page predictions are public, so the demo replays the paper:
//   Table I   URL classifiers on clean ("normal") and noisy ("degraded") URLs
//   Table II  URL-only, JavaScript-only and fused detectors on the noisy test set
//   Fig. 7    URL logistic-regression confusion matrix on the balanced 4,000-page test set
// Counts for the other detectors are rebuilt from Table II's precision and recall on the same
// 2,000 malicious / 2,000 benign pages (caught = recall x 2,000; false alarms = caught / precision
// - caught). For the URL model this reproduces Fig. 7 exactly (1,878 caught, 22 false alarms),
// and every rebuilt set of counts reproduces its reported accuracy to within 0.001.
// ALBERT on the script alone is left out of the page grid: its reported accuracy does not match
// a balanced 4,000-page test set, so its counts cannot be rebuilt safely.
window.CODEBERT_DATA = {
  test: { malicious: 2000, benign: 2000 },
  dataset: { pages: 20000, train: 16000, test: 4000, urls_in_corpus: 651191 },
  detectors: [
    { id: "url", label: "URL only", long: "Logistic regression on the URL",
      acc: 0.9640, prec: 0.9886, rec: 0.9388, f1: 0.9631, caught: 1878, false_alarms: 22, exact: true },
    { id: "url_albert", label: "URL + ALBERT", long: "URL model fused with ALBERT reading the script as text",
      acc: 0.9676, prec: 0.9835, rec: 0.9512, f1: 0.9671, caught: 1902, false_alarms: 32 },
    { id: "url_codebert", label: "URL + CodeBERT", long: "URL model fused with CodeBERT reading the script as code",
      acc: 0.9772, prec: 0.9914, rec: 0.9627, f1: 0.9767, caught: 1925, false_alarms: 17 },
    { id: "codebert", label: "CodeBERT, script only", long: "CodeBERT reading the script alone",
      acc: 0.9970, prec: 0.9955, rec: 0.9985, f1: 0.9970, caught: 1997, false_alarms: 9 }
  ],
  albert_script_only: { acc: 0.5634, prec: 0.5803, rec: 0.7770, f1: 0.6644 },
  url_models: [
    { id: "LR", label: "Logistic regression",
      normal: { acc: 0.9636, prec: 0.9902, rec: 0.9364, f1: 0.9625, auc: 0.9956 },
      degraded: { acc: 0.9304, prec: 0.9502, rec: 0.9084, f1: 0.9288, auc: 0.9763 } },
    { id: "RF", label: "Random forest",
      normal: { acc: 0.9784, prec: 0.9877, rec: 0.9688, f1: 0.9781, auc: 0.9978 },
      degraded: { acc: 0.8862, prec: 0.9061, rec: 0.8616, f1: 0.8833, auc: 0.9591 } },
    { id: "CNN", label: "CNN",
      normal: { acc: 0.9854, prec: 0.9907, rec: 0.9800, f1: 0.9853, auc: 0.9982 },
      degraded: { acc: 0.9056, prec: 0.9046, rec: 0.9068, f1: 0.9057, auc: 0.9625 } }
  ]
};
