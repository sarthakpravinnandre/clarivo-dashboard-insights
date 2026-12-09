"""
Deterministic Rules Engine for Data Transformations and Validation
"""

import asyncio
import json
import logging
import re
import unicodedata
from datetime import datetime
from typing import Any, Dict, List, Optional, Tuple
from enum import Enum
import uuid

import pandas as pd
import numpy as np
from pydantic import BaseModel, Field
from dateutil import parser as date_parser
try:
    import phonenumbers
except ImportError:
    phonenumbers = None
import email_validator

logger = logging.getLogger(__name__)

class RuleType(str, Enum):
    TRIM = "trim"
    CASE = "case"
    REGEX_REPLACE = "regex_replace"
    DATE_NORMALIZE = "date_normalize"
    PHONE_NORMALIZE = "phone_normalize"
    EMAIL_NORMALIZE = "email_normalize"
    UNICODE_NORMALIZE = "unicode_normalize"
    NULL_STANDARDIZE = "null_standardize"
    CATEGORICAL_STANDARDIZE = "categorical_standardize"

class TransformationRule(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    name: str
    rule_type: RuleType
    description: str
    column_pattern: Optional[str] = None
    semantic_type: Optional[str] = None
    parameters: Dict[str, Any] = {}
    priority: int = 100
    enabled: bool = True

class RuleApplication(BaseModel):
    rule_id: str
    column: str
    rows_affected: int
    changes_made: int
    success_rate: float
    errors: List[str] = []
    execution_time_ms: float

class DeterministicRulesEngine:
    """High-precision deterministic rules engine for data cleaning"""
    
    def __init__(self):
        self.transformation_rules: Dict[str, TransformationRule] = {}
        self._initialize_default_rules()
    
    def _initialize_default_rules(self):
        """Initialize default transformation rules"""
        
        # Basic text cleaning
        self.add_rule(TransformationRule(
            name="trim_whitespace",
            rule_type=RuleType.TRIM,
            description="Remove leading/trailing whitespace",
            parameters={"trim_type": "both"},
            priority=10
        ))
        
        self.add_rule(TransformationRule(
            name="normalize_unicode",
            rule_type=RuleType.UNICODE_NORMALIZE,
            description="Normalize Unicode characters",
            parameters={"form": "NFKC"},
            priority=5
        ))
        
        # Email normalization
        self.add_rule(TransformationRule(
            name="normalize_email",
            rule_type=RuleType.EMAIL_NORMALIZE,
            description="Normalize email addresses",
            semantic_type="email",
            parameters={"lowercase": True, "validate": True},
            priority=50
        ))
        
        # Phone normalization
        self.add_rule(TransformationRule(
            name="normalize_phone",
            rule_type=RuleType.PHONE_NORMALIZE,
            description="Normalize phone numbers",
            semantic_type="phone",
            parameters={"country_code": "US", "format": "E164"},
            priority=50
        ))
        
        # Date normalization
        self.add_rule(TransformationRule(
            name="normalize_dates",
            rule_type=RuleType.DATE_NORMALIZE,
            description="Normalize date formats",
            semantic_type="date",
            parameters={"target_format": "ISO"},
            priority=50
        ))
        
        # Null standardization
        self.add_rule(TransformationRule(
            name="standardize_nulls",
            rule_type=RuleType.NULL_STANDARDIZE,
            description="Standardize null values",
            parameters={
                "null_values": ["", " ", "null", "NULL", "None", "N/A", "#N/A"],
                "replacement": None
            },
            priority=15
        ))
    
    def add_rule(self, rule: TransformationRule) -> str:
        """Add transformation rule"""
        self.transformation_rules[rule.id] = rule
        return rule.id
    
    async def apply_transformations(self, df: pd.DataFrame, 
                                  semantic_types: Dict[str, str],
                                  rule_ids: Optional[List[str]] = None) -> List[RuleApplication]:
        """Apply transformation rules to dataframe"""
        
        if rule_ids is None:
            rule_ids = list(self.transformation_rules.keys())
        
        # Sort by priority
        rules_to_apply = [(self.transformation_rules[rid], rid) for rid in rule_ids 
                         if rid in self.transformation_rules and self.transformation_rules[rid].enabled]
        rules_to_apply.sort(key=lambda x: x[0].priority)
        
        results = []
        
        for rule, rule_id in rules_to_apply:
            try:
                result = await self._apply_single_rule(df, rule, semantic_types)
                if result:
                    results.append(result)
            except Exception as e:
                logger.error(f"Error applying rule {rule.name}: {str(e)}")
        
        return results
    
    async def _apply_single_rule(self, df: pd.DataFrame, rule: TransformationRule,
                               semantic_types: Dict[str, str]) -> Optional[RuleApplication]:
        """Apply single transformation rule"""
        start_time = asyncio.get_event_loop().time()
        
        # Find matching columns
        matching_columns = self._find_matching_columns(df, rule, semantic_types)
        if not matching_columns:
            return None
        
        total_changes = 0
        errors = []
        
        for column in matching_columns:
            try:
                changes = await self._apply_rule_to_column(df, rule, column)
                total_changes += changes
            except Exception as e:
                errors.append(f"Error in column {column}: {str(e)}")
        
        execution_time = (asyncio.get_event_loop().time() - start_time) * 1000
        
        return RuleApplication(
            rule_id=rule.id,
            column=",".join(matching_columns),
            rows_affected=len(df),
            changes_made=total_changes,
            success_rate=1.0 - (len(errors) / max(len(matching_columns), 1)),
            errors=errors,
            execution_time_ms=execution_time
        )
    
    def _find_matching_columns(self, df: pd.DataFrame, rule: TransformationRule,
                              semantic_types: Dict[str, str]) -> List[str]:
        """Find columns that match rule criteria"""
        
        # Match by semantic type
        if rule.semantic_type:
            return [col for col, sem_type in semantic_types.items() 
                   if sem_type == rule.semantic_type and col in df.columns]
        
        # Match by column pattern
        if rule.column_pattern:
            pattern = re.compile(rule.column_pattern, re.IGNORECASE)
            return [col for col in df.columns if pattern.search(col)]
        
        # Apply to all text columns for general rules
        if rule.rule_type in [RuleType.TRIM, RuleType.UNICODE_NORMALIZE, RuleType.NULL_STANDARDIZE]:
            return [col for col in df.columns if df[col].dtype == 'object']
        
        return []
    
    async def _apply_rule_to_column(self, df: pd.DataFrame, rule: TransformationRule, 
                                  column: str) -> int:
        """Apply rule to specific column"""
        
        series = df[column].copy()
        original_series = series.copy()
        
        if rule.rule_type == RuleType.TRIM:
            series = self._apply_trim(series, rule.parameters)
        elif rule.rule_type == RuleType.CASE:
            series = self._apply_case(series, rule.parameters)
        elif rule.rule_type == RuleType.UNICODE_NORMALIZE:
            series = self._apply_unicode_normalize(series, rule.parameters)
        elif rule.rule_type == RuleType.EMAIL_NORMALIZE:
            series = self._apply_email_normalize(series, rule.parameters)
        elif rule.rule_type == RuleType.PHONE_NORMALIZE:
            series = self._apply_phone_normalize(series, rule.parameters)
        elif rule.rule_type == RuleType.DATE_NORMALIZE:
            series = self._apply_date_normalize(series, rule.parameters)
        elif rule.rule_type == RuleType.NULL_STANDARDIZE:
            series = self._apply_null_standardize(series, rule.parameters)
        
        # Count changes and update dataframe
        changes = (original_series != series).sum()
        if changes > 0:
            df[column] = series
        
        return changes
    
    def _apply_trim(self, series: pd.Series, params: Dict[str, Any]) -> pd.Series:
        """Apply trim transformation"""
        if series.dtype != 'object':
            return series
        
        trim_type = params.get('trim_type', 'both')
        if trim_type == 'left':
            return series.str.lstrip()
        elif trim_type == 'right':
            return series.str.rstrip()
        else:
            return series.str.strip()
    
    def _apply_unicode_normalize(self, series: pd.Series, params: Dict[str, Any]) -> pd.Series:
        """Apply Unicode normalization"""
        if series.dtype != 'object':
            return series
        
        form = params.get('form', 'NFKC')
        
        def normalize_text(text):
            if pd.isna(text):
                return text
            return unicodedata.normalize(form, str(text))
        
        return series.apply(normalize_text)
    
    def _apply_email_normalize(self, series: pd.Series, params: Dict[str, Any]) -> pd.Series:
        """Apply email normalization"""
        if series.dtype != 'object':
            return series
        
        lowercase = params.get('lowercase', True)
        validate = params.get('validate', True)
        
        def normalize_email(email):
            if pd.isna(email):
                return email
            
            email = str(email).strip()
            
            if validate:
                try:
                    valid_email = email_validator.validate_email(email)
                    email = valid_email.email
                except:
                    return email
            
            return email.lower() if lowercase else email
        
        return series.apply(normalize_email)
    
    def _apply_phone_normalize(self, series: pd.Series, params: Dict[str, Any]) -> pd.Series:
        """Apply phone normalization"""
        if series.dtype != 'object':
            return series
        
        country_code = params.get('country_code', 'US')
        format_type = params.get('format', 'E164')
        
        def normalize_phone(phone):
            if pd.isna(phone):
                return phone
            
            if phonenumbers is None:
                digits = re.sub(r"\D", "", str(phone))
                return digits if len(digits) >= 7 else phone
            try:
                parsed = phonenumbers.parse(str(phone), country_code)
                if phonenumbers.is_valid_number(parsed):
                    if format_type == 'E164':
                        return phonenumbers.format_number(parsed, phonenumbers.PhoneNumberFormat.E164)
                    elif format_type == 'NATIONAL':
                        return phonenumbers.format_number(parsed, phonenumbers.PhoneNumberFormat.NATIONAL)
            except:
                pass
            
            return phone
        
        return series.apply(normalize_phone)
    
    def _apply_date_normalize(self, series: pd.Series, params: Dict[str, Any]) -> pd.Series:
        """Apply date normalization"""
        target_format = params.get('target_format', 'ISO')
        
        def normalize_date(date_val):
            if pd.isna(date_val):
                return date_val
            
            try:
                if isinstance(date_val, (datetime, pd.Timestamp)):
                    parsed_date = date_val
                else:
                    parsed_date = date_parser.parse(str(date_val))
                
                if target_format == 'ISO':
                    return parsed_date.strftime('%Y-%m-%d')
                elif target_format == 'US':
                    return parsed_date.strftime('%m/%d/%Y')
                else:
                    return parsed_date.strftime(target_format)
            except:
                return date_val
        
        return series.apply(normalize_date)
    
    def _apply_null_standardize(self, series: pd.Series, params: Dict[str, Any]) -> pd.Series:
        """Apply null standardization"""
        null_values = params.get('null_values', [])
        replacement = params.get('replacement', None)
        
        def standardize_null(value):
            if pd.isna(value) or str(value).strip() in null_values:
                return replacement
            return value
        
        return series.apply(standardize_null)

# Global instance
rules_engine = DeterministicRulesEngine()