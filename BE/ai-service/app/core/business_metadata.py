"""Validated compatibility metadata for templates and legal-document ingestion."""

from pathlib import Path

from pydantic import BaseModel, Field, model_validator


class DocumentType(BaseModel):
    label: str = Field(min_length=1)
    rank: int = Field(gt=0)
    codes: list[str]
    variants: dict[str, str] = Field(default_factory=dict)


class BusinessMetadata(BaseModel):
    query_terms: dict[str, str] = Field(default_factory=dict)
    term_aliases: dict[str, str] = Field(default_factory=dict)
    draft_roles: dict[str, list[str]]
    legacy_basis_labels: list[str]
    documents: list[DocumentType]
    unknown_document: DocumentType

    @model_validator(mode="after")
    def unique_metadata(self):
        for alias, term in self.query_terms.items():
            if not alias.strip() or alias != alias.lower() or not term.strip():
                raise ValueError("Invalid query term")
        for alias, term in self.term_aliases.items():
            if not alias.strip() or not term.strip() or term in self.term_aliases:
                raise ValueError("Invalid or chained legal term alias")
        seen = set()
        for role, keys in self.draft_roles.items():
            if not keys or not role:
                raise ValueError("Each draft role needs a canonical key")
            for key in keys:
                if not key.isalnum() or key != key.lower() or key in seen:
                    raise ValueError(f"Invalid or ambiguous draft field alias: {key}")
                seen.add(key)
        codes = [code.upper() for doc in self.documents for code in doc.codes]
        labels = [doc.label.casefold() for doc in self.documents]
        if "" in codes or len(codes) != len(set(codes)) or len(labels) != len(set(labels)):
            raise ValueError("Invalid or ambiguous document metadata")
        for doc in self.documents:
            if any(not selector.strip() or variant.casefold() not in labels
                   for selector, variant in doc.variants.items()):
                raise ValueError("Unknown document variant")
        return self


metadata = BusinessMetadata.model_validate_json(
    Path(__file__).resolve().parents[1].joinpath("business_metadata.json").read_bytes()
)
