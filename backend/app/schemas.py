"""Pydantic request/response models for the EXOPULSE REST API."""

from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, Field, field_validator


class HealthResponse(BaseModel):
    status: str
    service: str
    version: str


class Planet(BaseModel):
    id: str
    name: str
    host: str | None = None
    method: str | None = None
    period_days: float | None = None
    radius_earth: float | None = None
    discovery_year: int | None = None
    facility: str | None = None
    distance_pc: float | None = None
    equilibrium_temp_k: float | None = None
    stellar_temp_k: float | None = None
    mass_earth: float | None = None
    semi_major_axis_au: float | None = None
    source: str


class PlanetPage(BaseModel):
    items: list[Planet]
    total: int
    limit: int
    offset: int
    live: bool
    source: str
    archive: str
    cache: str | None = None
    warning: str | None = None


class MethodsResponse(BaseModel):
    items: list[dict[str, Any]]
    live: bool
    cache: str | None = None
    warning: str | None = None


class Candidate(BaseModel):
    id: int
    start_index: int
    end_index: int
    mid_index: int
    start_time: float
    mid_time: float
    end_time: float
    depth: float
    depth_ppm: float
    duration_days: float
    snr: float
    score: float
    n_points: int


class AnalysisStats(BaseModel):
    n_observations: int
    time_span_days: float | None = None
    cadence_days: float | None = None
    noise_ppm: float | None = None
    deepest_depth_ppm: float | None = None
    detrend_window: int | None = None
    sigma_threshold: float | None = None
    n_candidates: int = 0


class AnalysisResult(BaseModel):
    id: str
    created_at: str
    name: str
    source: str
    is_demo: bool
    time_unit: str = "days"
    flux_unit: str = "relative"
    n_observations: int
    time: list[float]
    original: list[float]
    processed: list[float]
    candidates: list[Candidate]
    stats: AnalysisStats
    notes: list[str] = Field(default_factory=list)


class AnalyzeRequest(BaseModel):
    name: str = Field(default="Untitled light curve", max_length=160)
    source: str = Field(default="manual", max_length=40)
    is_demo: bool = False
    time: list[float]
    flux: list[float]
    time_unit: str = "days"
    notes: list[str] = Field(default_factory=list)

    @field_validator("time", "flux")
    @classmethod
    def not_empty(cls, value: list[float]) -> list[float]:
        if not value:
            raise ValueError("time and flux arrays must not be empty")
        return value


class PredictionRequest(BaseModel):
    time: list[float]
    flux: list[float]
    label: str = Field(default="Submitted light curve", max_length=160)
    explain: bool = True

    @field_validator("time", "flux")
    @classmethod
    def not_empty(cls, value: list[float]) -> list[float]:
        if not value:
            raise ValueError("time and flux arrays must not be empty")
        return value


class InputSummary(BaseModel):
    n_points: int
    cadence_days: float | None = None
    time_span_days: float | None = None
    noise_ppm: float | None = None
    detrend_window: int | None = None


class DemoMetrics(BaseModel):
    accuracy: float
    precision: float
    recall: float
    f1: float
    roc_auc: float
    confusion_matrix: list[list[int]]


class PredictionResult(BaseModel):
    id: str | None = None
    mode: Literal["live", "demo"]
    demo: bool
    is_planet_candidate: bool
    label: str
    probability_candidate: float
    probability_raw: float | None = None
    probability_false_positive: float
    confidence: float
    uncertainty: float | None = None
    uncertainty_method: str | None = None
    entropy: float | None = None
    out_of_range_features: list[str] = Field(default_factory=list)
    threshold: float | None = None
    temperature: float | None = None
    model_name: str
    model_version: str | None = None
    input_summary: InputSummary
    source_note: str
    disclaimer: str
    metrics: dict[str, Any] | None = None
    metrics_source: Literal["live", "illustrative"] | None = None
    bls: dict[str, Any] | None = None
    features: dict[str, float] | None = None
    feature_names: list[str] | None = None
    explanation: dict[str, Any] | None = None
    created_at: str


class ModelStatus(BaseModel):
    trained: bool
    mode: Literal["live", "demo"]
    name: str
    model_version: str | None = None
    artifact: str
    artifact_exists: bool
    metadata_exists: bool = False
    architecture: list[dict[str, Any]]
    input_shape: list[int]
    feature_shape: list[int] | None = None
    feature_names: list[str] | None = None
    threshold: float
    temperature: float = 1.0
    metrics: dict[str, Any] | None = None
    demo_metrics: DemoMetrics
    notice: str
    training_requirements: list[str]
    demo_disclaimer: str | None = None


class AnalysisHistoryItem(BaseModel):
    id: str
    created_at: str
    name: str
    source: str
    is_demo: bool
    n_observations: int
    n_candidates: int
    deepest_depth_ppm: float | None = None
    ai_mode: str | None = None
    ai_label: str | None = None
    ai_confidence: float | None = None
    duration_ms: float | None = None


class HistoryResponse(BaseModel):
    items: list[AnalysisHistoryItem]
    total: int


class KeplerFetchRequest(BaseModel):
    target: str = Field(min_length=2, max_length=64)
    mission: Literal["Kepler", "TESS"] = "Kepler"
    max_points: int = Field(default=3000, ge=200, le=6000)


class KeplerFetchResponse(BaseModel):
    target: str
    mission: str
    source: str
    time: list[float]
    flux: list[float]
    time_unit: str
    flux_unit: str
    n_observations: int
    message: str


class DatasetInfo(BaseModel):
    key: str
    name: str
    kind: str
    status: str
    detail: str
    endpoint: str | None = None


class OverviewResponse(BaseModel):
    generated_at: str
    archive: dict[str, Any]
    model: ModelStatus
    analysis: dict[str, Any]
    ml: dict[str, Any] | None = None
    datasets: list[DatasetInfo]


class MLPredictRequest(BaseModel):
    time: list[float]
    flux: list[float]
    label: str = Field(default="Submitted light curve", max_length=160)
    explain: bool = True
    source: str = Field(default="api", max_length=40)

    @field_validator("time", "flux")
    @classmethod
    def not_empty(cls, value: list[float]) -> list[float]:
        if not value:
            raise ValueError("time and flux arrays must not be empty")
        return value


class MLHistoryItem(BaseModel):
    id: str
    created_at: str
    name: str
    source: str
    mode: str
    model_version: str | None = None
    label: str | None = None
    probability_candidate: float | None = None
    is_planet_candidate: bool | None = None
    threshold: float | None = None
    uncertainty: float | None = None
    bls_period_days: float | None = None
    bls_snr: float | None = None
    n_points: int | None = None
    duration_ms: float | None = None


class MLHistoryResponse(BaseModel):
    items: list[MLHistoryItem]
    total: int
