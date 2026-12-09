import React from 'react';

interface ChartCardProps {
  children: React.ReactNode;
  className?: string;
}

export const ChartCard: React.FC<ChartCardProps> = ({ children, className = '' }) => {
  return (
    <div className={`bg-white/5 border border-white/20 rounded-lg p-4 ${className}`}>
      {children}
    </div>
  );
};

interface ChartCardHeaderProps {
  children: React.ReactNode;
  className?: string;
}

export const ChartCardHeader: React.FC<ChartCardHeaderProps> = ({ children, className = '' }) => {
  return (
    <div className={`mb-4 ${className}`}>
      {children}
    </div>
  );
};

interface ChartCardTitleProps {
  children: React.ReactNode;
  className?: string;
}

export const ChartCardTitle: React.FC<ChartCardTitleProps> = ({ children, className = '' }) => {
  return (
    <h3 className={`text-lg font-semibold text-white ${className}`}>
      {children}
    </h3>
  );
};

interface ChartCardDescriptionProps {
  children: React.ReactNode;
  className?: string;
}

export const ChartCardDescription: React.FC<ChartCardDescriptionProps> = ({ children, className = '' }) => {
  return (
    <p className={`text-sm text-gray-400 ${className}`}>
      {children}
    </p>
  );
};

interface ChartCardContentProps {
  children: React.ReactNode;
  className?: string;
}

export const ChartCardContent: React.FC<ChartCardContentProps> = ({ children, className = '' }) => {
  return (
    <div className={className}>
      {children}
    </div>
  );
};
