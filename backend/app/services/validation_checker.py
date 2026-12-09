"""
Validation & Consistency Checker Module
Implements rule-based validators, schema constraints, and cross-field validation
"""

import asyncio
import logging
import re
from datetime import datetime, timedelta
from typing import Any, Dict, List, Optional, Set, Tuple, Union, Callable
from enum import Enum
import uuid

import pandas as pd
import numpy as np
from pydantic import BaseModel, Field, validator
import email_validator
try:
    import phonenumbers
except ImportError:
    phonenumbers = None

logger = logging.getLogger(__name__)

class ValidationSeverity(str, Enum):
    """Validation severity levels"""
    INFO = "info"
    WARNING = "warning"
    ERROR = "error"  
    CRITICAL = "critical"

class ValidationType(str, Enum):
    """Types of validation checks"""
    FORMAT = "format"
    RANGE = "range"
    LENGTH = "length"
    REGEX = "regex"
    CROSS_FIELD = "cross_field"
    BUSINESS_RULE = "business_rule"
    REFERENTIAL_INTEGRITY = "referential_integrity"
    COMPLETENESS = "completeness"

class ValidationRule(BaseModel):
    """Individual validation rule"""
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    name: str
    description: str
    validation_type: ValidationType
    severity: ValidationSeverity = ValidationSeverity.ERROR
    columns: List[str] = []
    parameters: Dict[str, Any] = {}
    condition: Optional[str] = None  # SQL-like condition
    error_message: str = ""
    enabled: bool = True
    created_at: datetime = Field(default_factory=datetime.now)

class ValidationViolation(BaseModel):
    """Single validation violation"""
    rule_id: str
    rule_name: str
    row_index: int
    column: Optional[str] = None
    current_value: Any = None
    expected_value: Optional[Any] = None
    severity: ValidationSeverity
    message: str
    context: Dict[str, Any] = {}

class ValidationResult(BaseModel):
    """Result of validation check"""
    rule_id: str
    rule_name: str
    validation_type: ValidationType
    severity: ValidationSeverity
    passed: bool
    violations: List[ValidationViolation] = []
    violation_count: int = 0
    violation_percentage: float = 0.0
    total_checked: int = 0
    execution_time_ms: float = 0.0
    recommendations: List[str] = []

class CrossFieldConstraint(BaseModel):
    """Cross-field validation constraint"""
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    name: str
    description: str
    constraint_type: str  # comparison, dependency, calculation
    primary_column: str
    related_columns: List[str]
    operator: str  # >, <, =, !=, etc.
    expression: str  # Mathematical or logical expression
    severity: ValidationSeverity = ValidationSeverity.ERROR

class ValidationChecker:
    """Advanced validation and consistency checking service"""
    
    def __init__(self):
        self.validation_rules: Dict[str, ValidationRule] = {}
        self.cross_field_constraints: Dict[str, CrossFieldConstraint] = {}
        self._initialize_default_rules()
    
    def _initialize_default_rules(self):
        """Initialize comprehensive default validation rules"""
        
        # Email validation
        self.add_validation_rule(ValidationRule(
            name="email_format_validation",
            description="Validate email address format",
            validation_type=ValidationType.FORMAT,
            severity=ValidationSeverity.ERROR,
            parameters={"semantic_type": "email"},
            error_message="Invalid email format"
        ))
        
        # Phone validation
        self.add_validation_rule(ValidationRule(
            name="phone_format_validation", 
            description="Validate phone number format",
            validation_type=ValidationType.FORMAT,
            severity=ValidationSeverity.ERROR,
            parameters={"semantic_type": "phone", "country_code": "US"},
            error_message="Invalid phone number format"
        ))
        
        # Date validation
        self.add_validation_rule(ValidationRule(
            name="date_range_validation",
            description="Validate date is within reasonable range",
            validation_type=ValidationType.RANGE,
            severity=ValidationSeverity.WARNING,
            parameters={
                "semantic_type": "date",
                "min_date": "1900-01-01",
                "max_date": "2100-12-31"
            },
            error_message="Date outside reasonable range"
        ))
        
        # Completeness validation
        self.add_validation_rule(ValidationRule(
            name="required_field_validation",
            description="Check required fields are not null",
            validation_type=ValidationType.COMPLETENESS,
            severity=ValidationSeverity.CRITICAL,
            parameters={"check_null": True, "check_empty": True},
            error_message="Required field is missing"
        ))
        
        # Length validation for text fields
        self.add_validation_rule(ValidationRule(
            name="text_length_validation",
            description="Validate text field length constraints",
            validation_type=ValidationType.LENGTH,
            severity=ValidationSeverity.WARNING,
            parameters={"data_type": "object"},
            error_message="Text length outside expected range"
        ))
        
        # Numeric range validation
        self.add_validation_rule(ValidationRule(
            name="numeric_range_validation",
            description="Validate numeric values are within expected range",
            validation_type=ValidationType.RANGE,
            severity=ValidationSeverity.WARNING,
            parameters={"data_type": "numeric"},
            error_message="Numeric value outside expected range"
        ))
    
    def add_validation_rule(self, rule: ValidationRule) -> str:
        """Add validation rule"""
        self.validation_rules[rule.id] = rule
        logger.info(f"Added validation rule: {rule.name}")
        return rule.id
    
    def add_cross_field_constraint(self, constraint: CrossFieldConstraint) -> str:
        """Add cross-field constraint"""
        self.cross_field_constraints[constraint.id] = constraint
        logger.info(f"Added cross-field constraint: {constraint.name}")
        return constraint.id
    
    async def validate_data(self, df: pd.DataFrame, 
                           semantic_types: Dict[str, str],
                           column_profiles: Optional[Dict[str, Any]] = None,
                           rule_ids: Optional[List[str]] = None) -> List[ValidationResult]:
        """Comprehensive data validation"""
        
        if rule_ids is None:
            rule_ids = list(self.validation_rules.keys())
        
        results = []
        
        # Run individual validation rules
        for rule_id in rule_ids:
            if rule_id in self.validation_rules and self.validation_rules[rule_id].enabled:
                try:
                    result = await self._validate_single_rule(
                        df, self.validation_rules[rule_id], semantic_types, column_profiles
                    )
                    results.append(result)
                except Exception as e:
                    logger.error(f"Validation failed for rule {rule_id}: {str(e)}")
        
        # Run cross-field validations
        cross_field_results = await self._validate_cross_field_constraints(df, semantic_types)
        results.extend(cross_field_results)
        
        return results
    
    async def _validate_single_rule(self, df: pd.DataFrame, rule: ValidationRule,
                                   semantic_types: Dict[str, str],
                                   column_profiles: Optional[Dict[str, Any]]) -> ValidationResult:
        """Validate single rule"""
        
        start_time = asyncio.get_event_loop().time()
        
        # Find columns to validate
        target_columns = self._find_target_columns(df, rule, semantic_types)
        
        violations = []
        total_checked = 0
        
        for column in target_columns:
            column_violations, checked_count = await self._validate_column(
                df, column, rule, semantic_types, column_profiles
            )
            violations.extend(column_violations)
            total_checked += checked_count
        
        execution_time = (asyncio.get_event_loop().time() - start_time) * 1000
        violation_count = len(violations)
        violation_percentage = (violation_count / max(total_checked, 1)) * 100
        
        # Generate recommendations
        recommendations = self._generate_validation_recommendations(rule, violations, df)
        
        return ValidationResult(
            rule_id=rule.id,
            rule_name=rule.name,
            validation_type=rule.validation_type,
            severity=rule.severity,
            passed=violation_count == 0,
            violations=violations,
            violation_count=violation_count,
            violation_percentage=violation_percentage,
            total_checked=total_checked,
            execution_time_ms=execution_time,
            recommendations=recommendations
        )
    
    def _find_target_columns(self, df: pd.DataFrame, rule: ValidationRule,
                            semantic_types: Dict[str, str]) -> List[str]:
        """Find columns to apply validation rule to"""
        
        # If columns explicitly specified
        if rule.columns:
            return [col for col in rule.columns if col in df.columns]
        
        # Find by semantic type
        if rule.parameters.get("semantic_type"):
            target_type = rule.parameters["semantic_type"]
            return [col for col, sem_type in semantic_types.items() 
                   if sem_type == target_type and col in df.columns]
        
        # Find by data type
        if rule.parameters.get("data_type"):
            target_dtype = rule.parameters["data_type"]
            if target_dtype == "numeric":
                return [col for col in df.columns if df[col].dtype in ['int64', 'float64']]
            elif target_dtype == "object":
                return [col for col in df.columns if df[col].dtype == 'object']
        
        return []
    
    async def _validate_column(self, df: pd.DataFrame, column: str, rule: ValidationRule,
                              semantic_types: Dict[str, str],
                              column_profiles: Optional[Dict[str, Any]]) -> Tuple[List[ValidationViolation], int]:
        """Validate specific column against rule"""
        
        series = df[column]
        violations = []
        
        if rule.validation_type == ValidationType.FORMAT:
            violations = await self._validate_format(series, column, rule)
        
        elif rule.validation_type == ValidationType.RANGE:
            violations = await self._validate_range(series, column, rule)
        
        elif rule.validation_type == ValidationType.LENGTH:
            violations = await self._validate_length(series, column, rule)
        
        elif rule.validation_type == ValidationType.REGEX:
            violations = await self._validate_regex(series, column, rule)
        
        elif rule.validation_type == ValidationType.COMPLETENESS:
            violations = await self._validate_completeness(series, column, rule)
        
        # Apply condition filter if specified
        if rule.condition:
            violations = self._filter_violations_by_condition(df, violations, rule.condition)
        
        return violations, len(series)
    
    async def _validate_format(self, series: pd.Series, column: str, 
                              rule: ValidationRule) -> List[ValidationViolation]:
        """Validate data format"""
        
        violations = []
        semantic_type = rule.parameters.get("semantic_type", "")
        
        for idx, value in series.items():
            if pd.isna(value):
                continue
            
            is_valid = True
            error_msg = rule.error_message
            
            if semantic_type == "email":
                is_valid = self._validate_email_format(str(value))
            elif semantic_type == "phone":
                country_code = rule.parameters.get("country_code", "US")
                is_valid = self._validate_phone_format(str(value), country_code)
            elif semantic_type == "date":
                is_valid = self._validate_date_format(value)
            
            if not is_valid:
                violations.append(ValidationViolation(
                    rule_id=rule.id,
                    rule_name=rule.name,
                    row_index=int(idx),
                    column=column,
                    current_value=value,
                    severity=rule.severity,
                    message=error_msg or f"Invalid {semantic_type} format: {value}"
                ))
        
        return violations
    
    async def _validate_range(self, series: pd.Series, column: str,
                             rule: ValidationRule) -> List[ValidationViolation]:
        """Validate value ranges"""
        
        violations = []
        params = rule.parameters
        
        # Numeric range validation
        if series.dtype in ['int64', 'float64']:
            min_val = params.get("min_value")
            max_val = params.get("max_value")
            
            for idx, value in series.items():
                if pd.isna(value):
                    continue
                
                if min_val is not None and value < min_val:
                    violations.append(ValidationViolation(
                        rule_id=rule.id,
                        rule_name=rule.name,
                        row_index=int(idx),
                        column=column,
                        current_value=value,
                        expected_value=f">= {min_val}",
                        severity=rule.severity,
                        message=f"Value {value} below minimum {min_val}"
                    ))
                
                elif max_val is not None and value > max_val:
                    violations.append(ValidationViolation(
                        rule_id=rule.id,
                        rule_name=rule.name,
                        row_index=int(idx),
                        column=column,
                        current_value=value,
                        expected_value=f"<= {max_val}",
                        severity=rule.severity,
                        message=f"Value {value} above maximum {max_val}"
                    ))
        
        # Date range validation
        elif params.get("semantic_type") == "date":
            min_date = params.get("min_date")
            max_date = params.get("max_date")
            
            if min_date:
                min_date = pd.to_datetime(min_date)
            if max_date:
                max_date = pd.to_datetime(max_date)
            
            for idx, value in series.items():
                if pd.isna(value):
                    continue
                
                try:
                    date_val = pd.to_datetime(value)
                    
                    if min_date and date_val < min_date:
                        violations.append(ValidationViolation(
                            rule_id=rule.id,
                            rule_name=rule.name,
                            row_index=int(idx),
                            column=column,
                            current_value=value,
                            severity=rule.severity,
                            message=f"Date {value} before minimum {min_date.date()}"
                        ))
                    
                    elif max_date and date_val > max_date:
                        violations.append(ValidationViolation(
                            rule_id=rule.id,
                            rule_name=rule.name,
                            row_index=int(idx),
                            column=column,
                            current_value=value,
                            severity=rule.severity,
                            message=f"Date {value} after maximum {max_date.date()}"
                        ))
                
                except:
                    # Invalid date format - will be caught by format validation
                    pass
        
        return violations
    
    async def _validate_length(self, series: pd.Series, column: str,
                              rule: ValidationRule) -> List[ValidationViolation]:
        """Validate text length constraints"""
        
        violations = []
        params = rule.parameters
        
        min_length = params.get("min_length")
        max_length = params.get("max_length")
        
        if series.dtype != 'object':
            return violations
        
        for idx, value in series.items():
            if pd.isna(value):
                continue
            
            text_length = len(str(value))
            
            if min_length is not None and text_length < min_length:
                violations.append(ValidationViolation(
                    rule_id=rule.id,
                    rule_name=rule.name,
                    row_index=int(idx),
                    column=column,
                    current_value=value,
                    severity=rule.severity,
                    message=f"Text length {text_length} below minimum {min_length}"
                ))
            
            elif max_length is not None and text_length > max_length:
                violations.append(ValidationViolation(
                    rule_id=rule.id,
                    rule_name=rule.name,
                    row_index=int(idx),
                    column=column,
                    current_value=value,
                    severity=rule.severity,
                    message=f"Text length {text_length} above maximum {max_length}"
                ))
        
        return violations
    
    async def _validate_regex(self, series: pd.Series, column: str,
                             rule: ValidationRule) -> List[ValidationViolation]:
        """Validate using regex pattern"""
        
        violations = []
        pattern = rule.parameters.get("pattern")
        
        if not pattern or series.dtype != 'object':
            return violations
        
        regex = re.compile(pattern)
        
        for idx, value in series.items():
            if pd.isna(value):
                continue
            
            if not regex.match(str(value)):
                violations.append(ValidationViolation(
                    rule_id=rule.id,
                    rule_name=rule.name,
                    row_index=int(idx),
                    column=column,
                    current_value=value,
                    severity=rule.severity,
                    message=f"Value does not match required pattern: {pattern}"
                ))
        
        return violations
    
    async def _validate_completeness(self, series: pd.Series, column: str,
                                    rule: ValidationRule) -> List[ValidationViolation]:
        """Validate completeness (null/empty checks)"""
        
        violations = []
        params = rule.parameters
        
        check_null = params.get("check_null", True)
        check_empty = params.get("check_empty", False)
        
        for idx, value in series.items():
            is_violation = False
            message = ""
            
            if check_null and pd.isna(value):
                is_violation = True
                message = "Field is null/missing"
            
            elif check_empty and not pd.isna(value) and str(value).strip() == "":
                is_violation = True  
                message = "Field is empty"
            
            if is_violation:
                violations.append(ValidationViolation(
                    rule_id=rule.id,
                    rule_name=rule.name,
                    row_index=int(idx),
                    column=column,
                    current_value=value,
                    severity=rule.severity,
                    message=message
                ))
        
        return violations
    
    def _validate_email_format(self, email: str) -> bool:
        """Validate email format"""
        try:
            email_validator.validate_email(email)
            return True
        except:
            return False
    
    def _validate_phone_format(self, phone: str, country_code: str = "US") -> bool:
        """Validate phone format"""
        if phonenumbers is None:
            import re
            return bool(re.fullmatch(r"[\d\s\-\+\(\)]{7,20}", str(phone or "").strip()))
        try:
            parsed_number = phonenumbers.parse(phone, country_code)
            return phonenumbers.is_valid_number(parsed_number)
        except:
            return False
    
    def _validate_date_format(self, date_val: Any) -> bool:
        """Validate date format"""
        try:
            pd.to_datetime(date_val)
            return True
        except:
            return False
    
    def _filter_violations_by_condition(self, df: pd.DataFrame, 
                                       violations: List[ValidationViolation],
                                       condition: str) -> List[ValidationViolation]:
        """Filter violations based on condition"""
        # Simple condition filtering - can be enhanced with proper SQL parsing
        filtered_violations = []
        
        try:
            # For now, just return all violations
            # In production, implement proper condition evaluation
            filtered_violations = violations
        except Exception as e:
            logger.warning(f"Condition filtering failed: {str(e)}")
            filtered_violations = violations
        
        return filtered_violations
    
    async def _validate_cross_field_constraints(self, df: pd.DataFrame,
                                               semantic_types: Dict[str, str]) -> List[ValidationResult]:
        """Validate cross-field constraints"""
        
        results = []
        
        for constraint_id, constraint in self.cross_field_constraints.items():
            try:
                result = await self._validate_single_constraint(df, constraint)
                results.append(result)
            except Exception as e:
                logger.error(f"Cross-field validation failed for {constraint_id}: {str(e)}")
        
        return results
    
    async def _validate_single_constraint(self, df: pd.DataFrame,
                                         constraint: CrossFieldConstraint) -> ValidationResult:
        """Validate single cross-field constraint"""
        
        start_time = asyncio.get_event_loop().time()
        violations = []
        
        primary_col = constraint.primary_column
        related_cols = constraint.related_columns
        
        # Check if all required columns exist
        all_columns = [primary_col] + related_cols
        if not all(col in df.columns for col in all_columns):
            return ValidationResult(
                rule_id=constraint.id,
                rule_name=constraint.name,
                validation_type=ValidationType.CROSS_FIELD,
                severity=constraint.severity,
                passed=False,
                violations=[],
                violation_count=0,
                violation_percentage=0.0,
                total_checked=0,
                execution_time_ms=0.0,
                recommendations=["Required columns not found in dataset"]
            )
        
        # Validate based on constraint type
        if constraint.constraint_type == "comparison":
            violations = self._validate_comparison_constraint(df, constraint)
        elif constraint.constraint_type == "dependency":
            violations = self._validate_dependency_constraint(df, constraint)
        elif constraint.constraint_type == "calculation":
            violations = self._validate_calculation_constraint(df, constraint)
        
        execution_time = (asyncio.get_event_loop().time() - start_time) * 1000
        total_checked = len(df)
        violation_count = len(violations)
        violation_percentage = (violation_count / max(total_checked, 1)) * 100
        
        return ValidationResult(
            rule_id=constraint.id,
            rule_name=constraint.name,
            validation_type=ValidationType.CROSS_FIELD,
            severity=constraint.severity,
            passed=violation_count == 0,
            violations=violations,
            violation_count=violation_count,
            violation_percentage=violation_percentage,
            total_checked=total_checked,
            execution_time_ms=execution_time,
            recommendations=[]
        )
    
    def _validate_comparison_constraint(self, df: pd.DataFrame,
                                       constraint: CrossFieldConstraint) -> List[ValidationViolation]:
        """Validate comparison constraint (e.g., start_date < end_date)"""
        
        violations = []
        primary_col = constraint.primary_column
        related_col = constraint.related_columns[0] if constraint.related_columns else None
        
        if not related_col:
            return violations
        
        operator = constraint.operator
        
        for idx in df.index:
            primary_val = df.loc[idx, primary_col]
            related_val = df.loc[idx, related_col]
            
            # Skip if either value is null
            if pd.isna(primary_val) or pd.isna(related_val):
                continue
            
            is_valid = True
            
            try:
                if operator == ">":
                    is_valid = primary_val > related_val
                elif operator == ">=":
                    is_valid = primary_val >= related_val
                elif operator == "<":
                    is_valid = primary_val < related_val
                elif operator == "<=":
                    is_valid = primary_val <= related_val
                elif operator == "==":
                    is_valid = primary_val == related_val
                elif operator == "!=":
                    is_valid = primary_val != related_val
                
                if not is_valid:
                    violations.append(ValidationViolation(
                        rule_id=constraint.id,
                        rule_name=constraint.name,
                        row_index=int(idx),
                        column=primary_col,
                        current_value=primary_val,
                        severity=constraint.severity,
                        message=f"{primary_col} ({primary_val}) should be {operator} {related_col} ({related_val})",
                        context={
                            "primary_column": primary_col,
                            "related_column": related_col,
                            "primary_value": primary_val,
                            "related_value": related_val,
                            "operator": operator
                        }
                    ))
            
            except Exception as e:
                logger.warning(f"Comparison validation error at row {idx}: {str(e)}")
        
        return violations
    
    def _validate_dependency_constraint(self, df: pd.DataFrame,
                                       constraint: CrossFieldConstraint) -> List[ValidationViolation]:
        """Validate dependency constraint (e.g., if A then B)"""
        
        violations = []
        # Implement dependency logic based on constraint.expression
        # This is a placeholder for more complex dependency validation
        
        return violations
    
    def _validate_calculation_constraint(self, df: pd.DataFrame,
                                        constraint: CrossFieldConstraint) -> List[ValidationViolation]:
        """Validate calculation constraint (e.g., total = sum of parts)"""
        
        violations = []
        # Implement calculation validation based on constraint.expression
        # This is a placeholder for mathematical constraint validation
        
        return violations
    
    def _generate_validation_recommendations(self, rule: ValidationRule,
                                           violations: List[ValidationViolation],
                                           df: pd.DataFrame) -> List[str]:
        """Generate recommendations based on validation results"""
        
        recommendations = []
        
        if not violations:
            return recommendations
        
        violation_percentage = (len(violations) / len(df)) * 100
        
        if rule.validation_type == ValidationType.FORMAT:
            if violation_percentage > 50:
                recommendations.append("High format violation rate - consider data source review")
            recommendations.append("Implement data cleaning rules for format standardization")
        
        elif rule.validation_type == ValidationType.COMPLETENESS:
            if violation_percentage > 20:
                recommendations.append("High missing data rate - implement data collection improvements")
            recommendations.append("Consider imputation strategies for missing values")
        
        elif rule.validation_type == ValidationType.RANGE:
            recommendations.append("Review outlier values and consider data validation at source")
            recommendations.append("Implement range constraints in data entry systems")
        
        elif rule.validation_type == ValidationType.CROSS_FIELD:
            recommendations.append("Review business logic and implement cross-field validation")
        
        return recommendations

# Global instance
validation_checker = ValidationChecker()