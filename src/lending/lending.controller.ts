import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
  Post,
  Put,
  Query,
  StreamableFile,
  UploadedFiles,
  UseInterceptors,
} from '@nestjs/common';
import { Authenticate, CurrentUser } from '@nestjs/authentication';
import { FileFieldsInterceptor } from '@nestjs/platform-express';
import { MerchantAuthProvider } from '../merchant-auth/merchant-auth.provider.js';
import type { MerchantProfile } from '../merchant-auth/merchant-auth.provider.js';
import { LenderKeyProvider } from '../onboarding/lender-key.provider.js';
import { LendingService } from './lending.service.js';
import { maxDocumentBytes } from './loan-documents.js';
import type { ApplicationFiles } from './loan-documents.js';
import {
  applicationSchema,
  applicationsQuerySchema,
  disbursementSchema,
  documentKindSchema,
  loanIdSchema,
  offerSchema,
  termsSchema,
} from './lending.schemas.js';
import type {
  Application,
  ApplicationsQuery,
  Disbursement,
  DocumentKind,
  LoanOffer,
  LoanTerms,
} from './lending.schemas.js';

@Controller('lender')
@Authenticate({ providers: [LenderKeyProvider] })
export class LenderLoansController {
  constructor(private readonly lending: LendingService) {}

  @Get('loan-terms')
  async terms(@CurrentUser('lenderId') lenderId: string) {
    return { terms: await this.lending.terms(lenderId) };
  }

  @Put('loan-terms')
  async updateTerms(
    @CurrentUser('lenderId') lenderId: string,
    @Body({ schema: termsSchema }) input: LoanTerms,
  ) {
    return { terms: await this.lending.updateTerms(lenderId, input) };
  }

  @Get('loan-applications')
  list(
    @CurrentUser('lenderId') lenderId: string,
    @Query({ schema: applicationsQuerySchema }) query: ApplicationsQuery,
  ) {
    return this.lending.applications({ lenderId }, query);
  }

  @Get('loan-applications/:id')
  @Header('Cache-Control', 'no-store')
  detail(
    @CurrentUser('lenderId') lenderId: string,
    @Param('id', { schema: loanIdSchema }) id: string,
  ) {
    return this.lending.detail(lenderId, id);
  }

  @Get('loan-applications/:id/documents/:kind')
  @Header('Cache-Control', 'no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  async document(
    @CurrentUser('lenderId') lenderId: string,
    @Param('id', { schema: loanIdSchema }) id: string,
    @Param('kind', { schema: documentKindSchema }) kind: DocumentKind,
  ) {
    const { filename, content } = await this.lending.document(
      lenderId,
      id,
      kind,
    );
    return new StreamableFile(content, {
      type: 'application/octet-stream',
      disposition: `attachment; filename="${filename}"`,
    });
  }

  @Post('loan-applications/:id/offer')
  @HttpCode(200)
  offer(
    @CurrentUser('lenderId') lenderId: string,
    @Param('id', { schema: loanIdSchema }) id: string,
    @Body({ schema: offerSchema }) input: LoanOffer,
  ) {
    return this.lending.offer(lenderId, id, input);
  }

  @Post('loan-applications/:id/reject')
  @HttpCode(200)
  reject(
    @CurrentUser('lenderId') lenderId: string,
    @Param('id', { schema: loanIdSchema }) id: string,
  ) {
    return this.lending.reject(lenderId, id);
  }

  @Post('loan-applications/:id/disbursement')
  @HttpCode(200)
  disburse(
    @CurrentUser('lenderId') lenderId: string,
    @Param('id', { schema: loanIdSchema }) id: string,
    @Body({ schema: disbursementSchema }) input: Disbursement,
  ) {
    return this.lending.disburse(lenderId, id, input);
  }
}

@Controller('merchant/loan-applications')
@Authenticate({ providers: [MerchantAuthProvider] })
export class MerchantLoansController {
  constructor(private readonly lending: LendingService) {}

  @Get()
  list(
    @CurrentUser('id') merchantId: string,
    @Query({ schema: applicationsQuerySchema }) query: ApplicationsQuery,
  ) {
    return this.lending.applications({ merchantId }, query);
  }

  @Post()
  @UseInterceptors(
    FileFieldsInterceptor(
      [
        { name: 'identity', maxCount: 1 },
        { name: 'businessPermit', maxCount: 1 },
      ],
      {
        limits: {
          files: 2,
          fileSize: maxDocumentBytes,
          fields: 4,
          fieldSize: 1024,
        },
      },
    ),
  )
  submit(
    @CurrentUser() profile: MerchantProfile,
    @Body({ schema: applicationSchema }) input: Application,
    @UploadedFiles() files: ApplicationFiles | undefined,
  ) {
    return this.lending.submit(profile, input, files);
  }

  @Post(':id/accept')
  @HttpCode(200)
  accept(
    @CurrentUser('id') merchantId: string,
    @Param('id', { schema: loanIdSchema }) id: string,
  ) {
    return this.lending.accept(merchantId, id);
  }
}
