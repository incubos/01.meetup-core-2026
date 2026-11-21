	nop
	sub	x9, sp, #20, lsl #12            // =81920
	str	xzr, [x9]
	sub	sp, sp, #48
	stp	x29, x30, [sp, #32]
	ldr	w8, #508
	ldr	w9, [x28, #32]
	cmp	x8, x9
	b.ne	#476
	mov	x14, x1
	ldr	w10, [x1, #12]
	sub	w11, w10, #1
	cbz	w10, #392
	cmp	w11, w10
	b.hs	#392
	ldr	x12, [x1, #16]
	mov	x8, #1000                       // =0x3e8
	movk	x8, #8, lsl #16
	cmp	x12, x8
	sub	w13, w10, #7
	csel	x0, xzr, x12, lt
	orr	w11, wzr, #0x1
	cmp	w13, #1
	b.le	#276
	mov	w12, #8000                      // =0x1f40
	sub	w15, w10, w11
	cmp	w13, w11
	sub	w16, w15, #7
	csel	w16, wzr, w16, lt
	mov	w8, #8000                       // =0x1f40
	cmp	w16, w8
	csel	w16, w12, w16, hi
	add	w15, w16, w11
	nop
	nop
	nop
	add	x2, x14, w11, sxtw #3
	ldr	x16, [x2, #16]
	add	x1, x0, x16
	mov	x8, #1000                       // =0x3e8
	movk	x8, #8, lsl #16
	cmp	x16, x8
	ldr	x17, [x2, #24]
	csel	x16, x0, x1, lt
	add	x1, x16, x17
	mov	x8, #1000                       // =0x3e8
	movk	x8, #8, lsl #16
	cmp	x17, x8
	ldr	x0, [x2, #32]
	csel	x16, x16, x1, lt
	add	x1, x16, x0
	mov	x8, #1000                       // =0x3e8
	movk	x8, #8, lsl #16
	cmp	x0, x8
	ldr	x17, [x2, #40]
	csel	x16, x16, x1, lt
	add	x1, x16, x17
	mov	x8, #1000                       // =0x3e8
	movk	x8, #8, lsl #16
	cmp	x17, x8
	ldr	x0, [x2, #48]
	csel	x16, x16, x1, lt
	add	x1, x16, x0
	mov	x8, #1000                       // =0x3e8
	movk	x8, #8, lsl #16
	cmp	x0, x8
	ldr	x17, [x2, #56]
	csel	x16, x16, x1, lt
	add	x1, x16, x17
	mov	x8, #1000                       // =0x3e8
	movk	x8, #8, lsl #16
	cmp	x17, x8
	ldr	x0, [x2, #64]
	csel	x16, x16, x1, lt
	add	x1, x16, x0
	mov	x8, #1000                       // =0x3e8
	movk	x8, #8, lsl #16
	cmp	x0, x8
	ldr	x17, [x2, #72]
	csel	x16, x16, x1, lt
	add	x0, x16, x17
	mov	x8, #1000                       // =0x3e8
	movk	x8, #8, lsl #16
	cmp	x17, x8
	add	w11, w11, #8
	csel	x0, x16, x0, lt
	cmp	w11, w15
	b.lt	#-204
	ldr	x15, [x28, #48]
	ldr	wzr, [x15]
	cmp	w11, w13
	b.lt	#-264
	cmp	w11, w10
	b.ge	#44
	add	x12, x14, w11, sxtw #3
	ldr	x12, [x12, #16]
	add	x13, x0, x12
	mov	x8, #1000                       // =0x3e8
	movk	x8, #8, lsl #16
	cmp	x12, x8
	add	w11, w11, #1
	csel	x0, x0, x13, lt
	cmp	w11, w10
	b.lt	#-36
	ldp	x29, x30, [sp, #32]
	add	sp, sp, #48
	ldr	x8, [x28, #40]
	cmp	sp, x8
	b.hi	#64
	ret
