'use client';

import React from 'react';
import { type CustomizationState } from '@/hooks/useCustomization';
import { StylesPanel } from './StylesPanel';
import { FabricPanel } from './FabricPanel';
import { StudioFabricPanel } from './StudioFabricPanel';
import { AccessoriesPanel } from './AccessoriesPanel';
import { FitPanel } from './FitPanel';
import { ReferencePanel } from './ReferencePanel';
import { PhotoFoundCard } from './PhotoFoundCard';
import { garmentKindOf } from '@/lib/garment-measurements';

// ═══════════════════════════════════════════════════════════════
//  SectionContent — renders the active panel based on expandedSection
//  Shared by MobileBottomSheet and DesktopConfigPanel.
// ═══════════════════════════════════════════════════════════════

import { type ApiProduct } from '@/lib/api-types';

interface SectionContentProps {
  customization: CustomizationState;
  product?: ApiProduct;
  selectedSize?: string | null;
}

export const SectionContent: React.FC<SectionContentProps> = ({ customization, product, selectedSize }) => {
  const { expandedSection } = customization;

  if (expandedSection === 'styles') {
    return (
      <>
      {customization.photoFound.length > 0 && (
        <PhotoFoundCard
          names={customization.photoFound}
          onDismiss={() => customization.setPhotoFound([])}
        />
      )}
      <StylesPanel
        selectedSilhouette={customization.selectedSilhouette}
        onSelectSilhouette={(id) => customization.setSelectedSilhouette(id)}
        selectedNeckline={customization.selectedNeckline}
        onSelectNeckline={(id) => customization.setSelectedNeckline(id)}
        selectedSleeve={customization.selectedSleeve}
        onSelectSleeve={(id) => customization.setSelectedSleeve(id)}
        clothingType={customization.clothingType ?? undefined}
        gender={customization.designGender ?? undefined}
        selectedCollar={customization.selectedCollar}
        onSelectCollar={(id) => customization.setSelectedCollar(id)}
        selectedSkirt={customization.selectedSkirt}
        onSelectSkirt={(id) => {
          customization.setSelectedSkirt(id);
          if (customization.clothingType === 'two_piece') customization.setSelectedTrouser(null);
        }}
        selectedTrouser={customization.selectedTrouser}
        onSelectTrouser={(id) => {
          customization.setSelectedTrouser(id);
          if (customization.clothingType === 'two_piece') customization.setSelectedSkirt(null);
        }}
        selectedFullBody={customization.selectedFullBody}
        onSelectFullBody={(id) => customization.setSelectedFullBody(id)}
        product={product}
        garment={customization.garment}
        withTrousers={customization.withTrousers}
        onToggleTrousers={
          customization.garment === 'agbada' || customization.garment === 'kaftan'
            ? customization.setWithTrousers
            : undefined
        }
      />
      </>
    );
  }

  if (expandedSection === 'fabric') {
    // The bespoke studio (no product) has fabric slots and the whole catalogue.
    if (!product) return <StudioFabricPanel customization={customization} />;
    return (
      <FabricPanel
        selectedFabric={customization.selectedFabric}
        onSelectFabric={(id) => customization.setSelectedFabric(id)}
        selectedColor={customization.selectedColor}
        onSelectColor={(color) => customization.setSelectedColor(color)}
        selectedSize={selectedSize}
        product={product}
        appliedFabric={customization.appliedFabric}
      />
    );
  }

  if (expandedSection === 'accessories') {
    return (
      <AccessoriesPanel
        selectedAccessories={customization.selectedAccessories}
        onToggle={customization.toggleAccessory}
        product={product}
        clothingType={customization.clothingType}
        gender={customization.designGender}
      />
    );
  }

  if (expandedSection === 'fit') {
    return (
      <FitPanel
        selectedFit={customization.selectedFit}
        onSelectFit={(id) => customization.setSelectedFit(id)}
        measurementSetName={customization.measurementSetName}
        onSelectMeasurementSet={customization.setMeasurementSetName}
        garmentKind={product?.kind === 'clothing' ? garmentKindOf(product.clothing?.taxonomy) : null}
        // Studio designs only: a product page's choices don't reach the order yet.
        showLength={customization.mode === 'studio' && customization.lengthApplies}
        selectedLength={customization.selectedLength}
        onSelectLength={customization.setSelectedLength}
      />
    );
  }

  if (expandedSection === 'reference') {
    return (
      <ReferencePanel
        referenceImages={customization.referenceImages}
        onRemove={customization.removeReference}
        onUploadClick={() => customization.fileInputRef.current?.click()}
        fileInputRef={customization.fileInputRef}
        onFileChange={customization.handleFileUpload}
        isUploading={customization.isUploading}
        uploadStatus={customization.uploadStatus}
        uploadError={customization.uploadError}
        userPrompt={customization.userPrompt}
        onPromptChange={customization.setUserPrompt}
        suggestedPrompt={customization.suggestedPrompt}
        isAnalyzing={customization.isAnalyzing}
      />
    );
  }

  return null;
};
