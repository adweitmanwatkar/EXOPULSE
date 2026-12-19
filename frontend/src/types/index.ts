export interface Planet {
  id: string;
  name: string;
  host: string | null;
  method: string | null;
  period_days: number | null;
  radius_earth: number | null;
  discovery_year: number | null;
  facility: string | null;
  distance_pc: number | null;
  equilibrium_temp_k: number | null;
  stellar_temp_k: number | null;
  mass_earth: number | null;
  semi_major_axis_au: number | null;
  source: string;
}

export interface PlanetPage {
  items: Planet[];
  total: number;
  limit: number;
  offset: number;
  live: boolean;
  source: string;
  archive: string;
  cache?: 'hit' | 'miss' | 'fallback' | string | null;
  warning: string | null;
}

export interface MethodCount {
  method: string;
  count: number;
}

export interface MethodsResponse {
  items: MethodCount[];
  live: boolean;
  cache?: string | null;
  warning: string | null;
}

export interface Candidate {
  id: number;
  start_index: number;
  end_index: number;
  mid_index: number;
  start_time: number;
  mid_time: number;
  end_time: number;
  depth: number;
  depth_ppm: number;
  duration_days: number;
  snr: number;
  score: number;
  n_points: number;
}

export interface AnalysisStats {
  n_observations: number;
  time_span_days: number | null;
  cadence_days: number | null;
  noise_ppm: number | null;
  deepest_depth_ppm: number | null;
  detrend_window: number | null;
  sigma_threshold: number | null;
  n_candidates: number;
}

export interface AnalysisResult {
  id: string;
  created_at: string;
  name: string;
  source: string;
  is_demo: boolean;
  time_unit: string;
  flux_unit: string;
  n_observations: number;
  time: number[];
  original: number[];
  processed: number[];
  candidates: Candidate[];
  stats: AnalysisStats;
  notes: string[];
}

export interface InputSummary {
  n_points: number;
  cadence_days: number | null;
  time_span_days: number | null;
  noise_ppm: number | null;
}

export interface DemoMetrics {
  accuracy: number;
  precision: number;
  recall: number;
  f1: number;
  roc_auc: number;
  confusion_matrix: number[][];
}

export interface TrainedMetrics extends DemoMetrics {
  balanced_accuracy?: number;
  specificity?: number;
  pr_auc?: number | null;
  threshold?: number;
  n_test?: number;
  n_train?: number;
  n_validation?: number;
  n_samples?: number;
  n_targets?: number;
  trained_at?: string;
  data_file?: string;
  group_split?: string;
  epochs_run?: number;
  train_seconds?: number;
  total_seconds?: number;
  test_class_counts?: { false_positive: number; planet_candidate: number };
  train_class_counts?: { false_positive: number; planet_candidate: number };
}

export interface ArchitectureLayer {
  layer: string;
  detail: string;
  branch?: 'cnn' | 'features' | 'fusion' | string;
}

export interface ModelStatus {
  trained: boolean;
  mode: 'live' | 'demo';
  name: string;
  model_version?: string | null;
  artifact: string;
  artifact_exists: boolean;
  metadata_exists?: boolean;
  architecture: ArchitectureLayer[];
  input_shape: number[];
  feature_shape?: number[] | null;
  feature_names?: string[] | null;
  threshold: number;
  temperature?: number;
  metrics: TrainedMetrics | null;
  demo_metrics: DemoMetrics;
  notice: string;
  training_requirements: string[];
  demo_disclaimer?: string | null;
}

export interface FeatureAttribution {
  name: string;
  label: string;
  unit: string;
  value: number;
  scaled_value: number;
  attribution: number;
  attribution_normalized: number;
  saliency_normalized: number;
}

export interface Explanation {
  method: string;
  n_steps: number;
  saliency_curve: number[];
  integrated_gradients_curve: number[];
  integrated_gradients_signed: number[];
  feature_attributions: FeatureAttribution[];
  note: string;
}

export interface BlsSummary {
  period_days: number;
  t0_days: number;
  duration_hours: number;
  bls_snr: number;
  n_transit_events: number;
}

export interface PredictionResult {
  id?: string | null;
  mode: 'live' | 'demo';
  demo: boolean;
  is_planet_candidate: boolean;
  label: string;
  probability_candidate: number;
  probability_raw?: number | null;
  probability_false_positive: number;
  confidence: number;
  uncertainty?: number | null;
  uncertainty_method?: string | null;
  entropy?: number | null;
  out_of_range_features?: string[];
  threshold?: number | null;
  temperature?: number | null;
  model_name: string;
  model_version?: string | null;
  input_summary: InputSummary;
  source_note: string;
  disclaimer: string;
  metrics: DemoMetrics | TrainedMetrics | null;
  metrics_source: 'live' | 'illustrative' | null;
  bls?: BlsSummary | null;
  features?: Record<string, number> | null;
  feature_names?: string[] | null;
  explanation?: Explanation | null;
  created_at: string;
}

export interface HistoryItem {
  id: string;
  created_at: string;
  name: string;
  source: string;
  is_demo: boolean;
  n_observations: number;
  n_candidates: number;
  deepest_depth_ppm: number | null;
  ai_mode: string | null;
  ai_label: string | null;
  ai_confidence: number | null;
  duration_ms: number | null;
}

export interface HistoryResponse {
  items: HistoryItem[];
  total: number;
}

export interface KeplerFetchResponse {
  target: string;
  mission: string;
  source: string;
  time: number[];
  flux: number[];
  time_unit: string;
  flux_unit: string;
  n_observations: number;
  message: string;
}

export interface ArchiveSummary {
  total_planets: number;
  total_methods: number;
  top_methods: MethodCount[];
  live: boolean;
  source: string;
  archive: string;
  updated_at: string;
  warning: string | null;
}

export interface DatasetInfo {
  key: string;
  name: string;
  kind: string;
  status: string;
  detail: string;
  endpoint: string | null;
}

export interface Overview {
  generated_at: string;
  archive: ArchiveSummary;
  model: ModelStatus;
  analysis: {
    total_runs: number;
    total_observations: number;
    total_candidates: number;
    demo_runs: number;
    last_run: string | null;
  };
  ml?: {
    total_runs: number;
    candidate_runs: number;
    live_runs: number;
    demo_runs: number;
    last_run: string | null;
  } | null;
  datasets: DatasetInfo[];
}

export interface FeatureImportanceItem {
  name: string;
  label: string;
  importance_mean: number;
  importance_std: number;
  rank?: number;
}

export interface BinaryMetrics {
  threshold?: number;
  accuracy: number;
  precision: number;
  recall: number;
  f1: number;
  specificity?: number;
  balanced_accuracy?: number;
  roc_auc: number | null;
  pr_auc?: number | null;
  confusion_matrix: number[][];
  n?: number;
  class_counts?: { false_positive: number; planet_candidate: number };
}

export interface MLTestMetrics extends BinaryMetrics {
  roc: { fpr: number[]; tpr: number[]; thresholds: number[] } | null;
  pr: { recall: number[]; precision: number[]; thresholds: number[] } | null;
  calibration: {
    bins: { mean_predicted: number; fraction_positive: number }[];
    ece: number | null;
    mce: number | null;
    brier: number | null;
  };
  threshold_sweep: { threshold: number; accuracy: number; precision: number; recall: number; f1: number }[];
  error_analysis: {
    false_positives: { target_id: string; y_true: number; probability: number }[];
    false_negatives: { target_id: string; y_true: number; probability: number }[];
    n_false_positives: number;
    n_false_negatives: number;
  };
  at_default_threshold?: BinaryMetrics;
}

export interface MLMetricsReport {
  available: boolean;
  notice?: string;
  demo_metrics?: DemoMetrics;
  demo_notice?: string;
  model_name?: string;
  model_version?: string;
  trained_at?: string;
  preprocessing_version?: string;
  dataset?: {
    n_samples: number;
    n_targets: number;
    class_counts: { false_positive: number; planet_candidate: number };
    imbalance_ratio?: number;
    class_weights_used?: Record<string, number>;
  };
  splits?: {
    grouped_by: string;
    n_train: number;
    n_validation: number;
    n_test: number;
    n_train_targets: number;
    n_validation_targets: number;
    n_test_targets: number;
    train_class_counts?: Record<string, number>;
    validation_class_counts?: Record<string, number>;
    test_class_counts?: Record<string, number>;
    test_targets?: string[];
  };
  decision?: {
    threshold_default: number;
    threshold_optimized: number;
    threshold_used: number;
    chosen_on: string;
    validation_f1_at_threshold: number;
    temperature: number;
    calibration_method: string;
  };
  train_metrics?: BinaryMetrics;
  validation_metrics?: BinaryMetrics;
  test_metrics?: MLTestMetrics;
  feature_importance?: FeatureImportanceItem[];
  feature_importance_meta?: {
    method: string;
    metric: string;
    baseline_score: number;
    repeats: number;
    note: string;
  };
  history_summary?: { epochs_run: number; best_epoch: number | null; final_loss: number | null; final_val_loss: number | null };
}

export interface TrainingEpoch {
  epoch: number;
  total_epochs?: number;
  loss?: number;
  accuracy?: number;
  precision?: number;
  recall?: number;
  roc_auc?: number;
  val_loss?: number;
  val_accuracy?: number;
  val_precision?: number;
  val_recall?: number;
  val_roc_auc?: number;
  learning_rate?: number;
}

export interface TrainingProgress {
  available: boolean;
  notice?: string;
  status?: string;
  training?: {
    model_name: string;
    model_version?: string;
    trained_at?: string;
    epochs_requested: number;
    epochs_run: number;
    best_epoch: number | null;
    history?: Record<string, (number | null)[] | undefined>;
    learning_rate?: (number | null)[];
    train_seconds?: number;
    optimizer?: string;
    loss?: string;
    class_weight?: Record<string, number>;
    early_stopping?: unknown;
  } | null;
  progress?: {
    status: string;
    epoch: number;
    total_epochs: number;
    history?: TrainingEpoch[];
  } | null;
}

export interface DatasetMetadata {
  available: boolean;
  notice?: string;
  name?: string;
  created_at?: string;
  source_catalog?: string;
  source_table?: string;
  light_curve_source?: string;
  label_mapping?: Record<string, number | string>;
  label_level?: string;
  selection?: string;
  selection_filters?: Record<string, number>;
  preprocessing?: Record<string, string | string[]>;
  feature_definitions?: Record<string, { label: string; unit: string; meaning: string }>;
  summary?: {
    n_targets: number;
    n_curve_samples: number;
    curve_shape: number[];
    feature_shape: number[];
    class_counts: { planet_candidate: number; false_positive: number };
    n_skipped: number;
    seconds_feature_build?: number;
  };
  splits?: { n_train_targets: number; n_validation_targets: number; n_test_targets: number; grouped_by: string };
  skipped?: { kepid: number; reason: string }[];
}

export interface GraphNode {
  id: string;
  label: number;
  label_name: string;
  kepoi_name?: string | null;
  kepler_name?: string | null;
  x: number;
  y: number;
  community: number;
  component: number;
  period_days: number | null;
  depth_ppm: number | null;
  duration_hours: number | null;
  bls_snr: number | null;
}

export interface GraphResponse {
  nodes: GraphNode[];
  edges: { source: string; target: string; weight: number }[];
  summary: {
    n_nodes: number;
    n_edges: number;
    n_components: number;
    n_communities: number;
    modularity: number;
    k_neighbours: number;
    features_used: string[];
    edge_weight: string;
    algorithms: string[];
    caveat: string;
  };
  communities: { community: number; size: number; confirmed_planets: number; false_positives: number; members: string[] }[];
  dataset: { n_targets: number; n_confirmed: number; n_false_positive: number };
}

export interface MLHistoryItem {
  id: string;
  created_at: string;
  name: string;
  source: string;
  mode: string;
  model_version: string | null;
  label: string | null;
  probability_candidate: number | null;
  is_planet_candidate: boolean | null;
  threshold: number | null;
  uncertainty: number | null;
  bls_period_days: number | null;
  bls_snr: number | null;
  n_points: number | null;
  duration_ms: number | null;
}

export interface MLHistoryResponse {
  items: MLHistoryItem[];
  total: number;
}
